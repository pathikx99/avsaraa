import "server-only";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { syncConfirmedOrderToShiprocket } from "@/lib/shiprocketService";
import { dispatchOrderSuccessEmails } from "@/lib/emailService";
import { sendWhatsAppOrderUpdate } from "@/lib/whatsappService";
import { awardOrderRewardPointsOnce } from "@/lib/rewardsAndGiftCards";
import { reportCriticalError } from "@/lib/monitoring";
import type { Order } from "@/types/order";
import {
  enqueueAndRunPostCommitJobsCore,
  processPendingBackgroundJobsCore,
  type BackgroundJobRecord,
  type BackgroundJobType,
  type JobExecutionHandlers,
} from "@/lib/jobQueueCore";

export type { BackgroundJobRecord, BackgroundJobType, JobExecutionHandlers };

function buildDefaultHandlers(): JobExecutionHandlers {
  return {
    awardRewards: async (adminClient, orderId) => {
      const { data: order } = await adminClient
        .from("orders")
        .select("id, user_id, total_amount, payment_status, shipping_address_snapshot")
        .eq("id", orderId)
        .maybeSingle();
      if (order) {
        await awardOrderRewardPointsOnce(adminClient, order);
      }
    },
    syncShiprocket: async (adminClient, orderId) => {
      const result = await syncConfirmedOrderToShiprocket(adminClient, orderId);
      if (result && result.configured && !result.success) {
        throw new Error(result.message || "Shiprocket sync failed");
      }
    },
    sendOrderEmails: async (adminClient, orderId) => {
      const { data: order } = await adminClient
        .from("orders")
        .select("*, order_items (*)")
        .eq("id", orderId)
        .maybeSingle();
      if (order) {
        await dispatchOrderSuccessEmails(order as Order);
      }
    },
    sendWhatsApp: async ({ to, orderNumber, statusLabel, messageText }) => {
      const res = await sendWhatsAppOrderUpdate({ to, orderNumber, statusLabel, messageText });
      if (!res.success && !res.simulated) {
        throw new Error(res.error || "WhatsApp delivery failed");
      }
    },
    onExhausted: (report) => reportCriticalError(report),
  };
}

export async function enqueueAndRunPostCommitJobs(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  params: {
    orderId: string;
    orderNumber: string;
    totalAmount: number;
    recipientName?: string | null;
    phoneNumber?: string | null;
    includeRewards?: boolean;
    whatsappMessageText?: string;
  },
  handlers?: JobExecutionHandlers
): Promise<{ queued: number; executed: number; failed: number }> {
  return enqueueAndRunPostCommitJobsCore(adminClient, params, {
    ...buildDefaultHandlers(),
    ...handlers,
  });
}

export async function processPendingBackgroundJobs(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  options?: { limit?: number; staleSeconds?: number; handlers?: JobExecutionHandlers }
): Promise<{ claimed: number; completed: number; failed: number }> {
  return processPendingBackgroundJobsCore(adminClient, {
    limit: options?.limit,
    staleSeconds: options?.staleSeconds,
    handlers: {
      ...buildDefaultHandlers(),
      ...options?.handlers,
    },
  });
}
