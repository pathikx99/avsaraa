import "server-only";
import { clawbackOrderRewardPointsOnce } from "@/lib/rewardsAndGiftCards";
import { recordAdminAuditLog } from "@/lib/auditLogger";
import { reportCriticalError } from "@/lib/monitoring";
import {
  processOrderRefundCore,
  reconcilePendingRazorpayRefund,
  type ProcessOrderRefundParams,
  type ProcessOrderRefundResult,
  type RefundIntentRecord,
} from "@/lib/refundCore";

export {
  reconcilePendingRazorpayRefund,
  type ProcessOrderRefundParams,
  type ProcessOrderRefundResult,
  type RefundIntentRecord,
};

export async function processOrderRefund(
  params: ProcessOrderRefundParams
): Promise<ProcessOrderRefundResult> {
  return processOrderRefundCore({
    ...params,
    hooks: {
      onClawback: (order) => clawbackOrderRewardPointsOnce(params.supabase, order),
      onAuditLog: (entry) => recordAdminAuditLog(params.supabase, entry),
      onCriticalError: (report) => reportCriticalError(report),
    },
  });
}
