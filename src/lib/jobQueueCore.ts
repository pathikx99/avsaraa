export type BackgroundJobType = "shiprocket_sync" | "order_email" | "order_whatsapp" | "award_rewards";

export interface BackgroundJobRecord {
  id: string;
  job_type: BackgroundJobType;
  dedup_key: string;
  payload: Record<string, unknown>;
  status: "pending" | "processing" | "completed" | "failed";
  attempts: number;
  max_attempts: number;
  run_after: string;
  locked_at?: string | null;
  last_error?: string | null;
}

export interface JobExecutionHandlers {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  syncShiprocket?: (adminClient: any, orderId: string) => Promise<void>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sendOrderEmails?: (adminClient: any, orderId: string) => Promise<void>;
  sendWhatsApp?: (payload: {
    to: string;
    orderNumber: string;
    statusLabel: string;
    messageText: string;
  }) => Promise<void>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  awardRewards?: (adminClient: any, orderId: string) => Promise<void>;
  onExhausted?: (report: {
    scope: string;
    severity: "critical";
    message: string;
    meta: Record<string, unknown>;
  }) => Promise<void>;
}

const BACKOFF_SECONDS = [30, 120, 300, 900, 1800];

async function executeSingleJob(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  job: Pick<BackgroundJobRecord, "job_type" | "payload">,
  handlers: JobExecutionHandlers
): Promise<void> {
  const orderId = String(job.payload?.orderId || "");

  if (job.job_type === "award_rewards") {
    if (handlers.awardRewards) await handlers.awardRewards(adminClient, orderId);
    return;
  }

  if (job.job_type === "shiprocket_sync") {
    if (handlers.syncShiprocket) await handlers.syncShiprocket(adminClient, orderId);
    return;
  }

  if (job.job_type === "order_email") {
    if (handlers.sendOrderEmails) await handlers.sendOrderEmails(adminClient, orderId);
    return;
  }

  if (job.job_type === "order_whatsapp") {
    const to = String(job.payload?.to || "").trim();
    const orderNumber = String(job.payload?.orderNumber || "");
    const statusLabel = String(job.payload?.statusLabel || "Confirmed");
    const messageText = String(job.payload?.messageText || "");
    if (!to || !messageText) return;
    if (handlers.sendWhatsApp) {
      await handlers.sendWhatsApp({ to, orderNumber, statusLabel, messageText });
    }
  }
}

async function markJobResult(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  job: BackgroundJobRecord,
  error: unknown | null,
  handlers: JobExecutionHandlers
): Promise<void> {
  const nowIso = new Date().toISOString();
  if (!error) {
    const { error: completeErr } = await adminClient
      .from("background_jobs")
      .update({
        status: "completed",
        locked_at: null,
        last_error: null,
        completed_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", job.id);
    if (completeErr) {
      console.error("[JobQueue] Failed to mark job completed:", job.id, completeErr);
    }
    return;
  }

  const errMsg = error instanceof Error ? error.message : String(error);
  const attempts = Number(job.attempts || 1);
  const maxAttempts = Number(job.max_attempts || 5);
  const exhausted = attempts >= maxAttempts;
  const delaySec = BACKOFF_SECONDS[Math.min(attempts - 1, BACKOFF_SECONDS.length - 1)] || 300;
  const nextRunIso = new Date(Date.now() + delaySec * 1000).toISOString();

  const { error: retryUpdateErr } = await adminClient
    .from("background_jobs")
    .update({
      status: exhausted ? "failed" : "pending",
      locked_at: null,
      run_after: nextRunIso,
      last_error: errMsg.slice(0, 500),
      updated_at: nowIso,
    })
    .eq("id", job.id);
  if (retryUpdateErr) {
    console.error("[JobQueue] Failed to update job retry state:", job.id, retryUpdateErr);
  }

  if (exhausted && handlers.onExhausted) {
    await handlers.onExhausted({
      scope: `jobs.${job.job_type}.exhausted`,
      severity: "critical",
      message: `Background job ${job.dedup_key} exhausted ${maxAttempts} attempts: ${errMsg}`,
      meta: { jobId: job.id, dedupKey: job.dedup_key, payload: job.payload },
    });
  }
}

export async function enqueueAndRunPostCommitJobsCore(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  params: {
    orderId: string;
    orderNumber: string;
    totalAmount: number;
    recipientName?: string | null;
    phoneNumber?: string | null;
    includeRewards?: boolean;
    whatsappMessageText?: string;
  },
  handlers: JobExecutionHandlers
): Promise<{ queued: number; executed: number; failed: number }> {
  const jobsToInsert: Array<{
    job_type: BackgroundJobType;
    dedup_key: string;
    payload: Record<string, unknown>;
  }> = [];

  if (params.includeRewards !== false) {
    jobsToInsert.push({
      job_type: "award_rewards",
      dedup_key: `award_rewards:${params.orderId}`,
      payload: { orderId: params.orderId },
    });
  }

  jobsToInsert.push({
    job_type: "shiprocket_sync",
    dedup_key: `shiprocket_sync:${params.orderId}`,
    payload: { orderId: params.orderId },
  });

  jobsToInsert.push({
    job_type: "order_email",
    dedup_key: `order_email:${params.orderId}`,
    payload: { orderId: params.orderId },
  });

  if (params.phoneNumber && params.phoneNumber.trim()) {
    const defaultMsg = `Namaste ${params.recipientName || "Patron"}! Payment received for Avsaraa order #${params.orderNumber} (₹${Number(params.totalAmount || 0).toLocaleString("en-IN")}). Your pieces are being prepared for dispatch.`;
    jobsToInsert.push({
      job_type: "order_whatsapp",
      dedup_key: `order_whatsapp:${params.orderId}:confirmed`,
      payload: {
        orderId: params.orderId,
        to: params.phoneNumber.trim(),
        orderNumber: params.orderNumber,
        statusLabel: "Confirmed",
        messageText: params.whatsappMessageText || defaultMsg,
      },
    });
  }

  let tableExists = false;
  let persistedJobs: BackgroundJobRecord[] = [];
  try {
    const { error: upsertErr } = await adminClient
      .from("background_jobs")
      .upsert(jobsToInsert, { onConflict: "dedup_key", ignoreDuplicates: true });

    if (!upsertErr) {
      tableExists = true;
      const { data: rows } = await adminClient
        .from("background_jobs")
        .select("*")
        .in(
          "dedup_key",
          jobsToInsert.map((j) => j.dedup_key)
        )
        .eq("status", "pending");
      persistedJobs = (rows as BackgroundJobRecord[] | null) || [];
    }
  } catch {
    // Table absent in legacy mock DB
  }

  if (!tableExists) {
    let executed = 0;
    let failed = 0;
    for (const j of jobsToInsert) {
      try {
        await executeSingleJob(adminClient, j, handlers);
        executed++;
      } catch {
        failed++;
      }
    }
    return { queued: jobsToInsert.length, executed, failed };
  }

  let executed = 0;
  let failed = 0;
  const nowIso = new Date().toISOString();

  for (const job of persistedJobs) {
    const { data: locked } = await adminClient
      .from("background_jobs")
      .update({
        status: "processing",
        locked_at: nowIso,
        attempts: (job.attempts || 0) + 1,
        updated_at: nowIso,
      })
      .eq("id", job.id)
      .eq("status", "pending")
      .select("*")
      .maybeSingle();

    if (!locked) continue;

    try {
      await executeSingleJob(adminClient, locked as BackgroundJobRecord, handlers);
      await markJobResult(adminClient, locked as BackgroundJobRecord, null, handlers);
      executed++;
    } catch (err) {
      await markJobResult(adminClient, locked as BackgroundJobRecord, err, handlers);
      failed++;
    }
  }

  return { queued: jobsToInsert.length, executed, failed };
}

export async function processPendingBackgroundJobsCore(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  options: { limit?: number; staleSeconds?: number; handlers: JobExecutionHandlers }
): Promise<{ claimed: number; completed: number; failed: number }> {
  const limit = options.limit ?? 20;
  const staleSeconds = options.staleSeconds ?? 120;

  let jobs: BackgroundJobRecord[] = [];
  const { data: claimed, error: claimErr } = await adminClient.rpc("claim_background_jobs", {
    p_limit: limit,
    p_stale_seconds: staleSeconds,
  });

  if (!claimErr && Array.isArray(claimed)) {
    jobs = claimed as BackgroundJobRecord[];
  } else {
    const nowIso = new Date().toISOString();
    const { data: rows } = await adminClient
      .from("background_jobs")
      .select("*")
      .eq("status", "pending")
      .lte("run_after", nowIso)
      .order("run_after", { ascending: true })
      .limit(limit);
    for (const row of (rows as BackgroundJobRecord[] | null) || []) {
      const { data: locked } = await adminClient
        .from("background_jobs")
        .update({
          status: "processing",
          locked_at: nowIso,
          attempts: (row.attempts || 0) + 1,
          updated_at: nowIso,
        })
        .eq("id", row.id)
        .eq("status", "pending")
        .select("*")
        .maybeSingle();
      if (locked) jobs.push(locked as BackgroundJobRecord);
    }
  }

  let completed = 0;
  let failed = 0;

  for (const job of jobs) {
    try {
      await executeSingleJob(adminClient, job, options.handlers);
      await markJobResult(adminClient, job, null, options.handlers);
      completed++;
    } catch (err) {
      await markJobResult(adminClient, job, err, options.handlers);
      failed++;
    }
  }

  return { claimed: jobs.length, completed, failed };
}
