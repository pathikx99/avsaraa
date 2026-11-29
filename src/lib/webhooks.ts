/**
 * Webhook Deduplication and Security Utility
 * Eliminates duplicate webhook event processing and replay attacks.
 */

const MAX_PROCESSED_WEBHOOKS = 5_000;
export const processedWebhooksMemory = new Set<string>();

/**
 * Checks if a webhook event ID has already been processed in memory.
 */
export function isWebhookProcessed(webhookId: string): boolean {
  return processedWebhooksMemory.has(webhookId);
}

/**
 * Marks a webhook event ID as processed in memory (bounded FIFO eviction).
 */
export function markWebhookProcessed(webhookId: string): void {
  if (!processedWebhooksMemory.has(webhookId) && processedWebhooksMemory.size >= MAX_PROCESSED_WEBHOOKS) {
    const oldest = processedWebhooksMemory.values().next().value;
    if (oldest !== undefined) {
      processedWebhooksMemory.delete(oldest);
    }
  }
  processedWebhooksMemory.add(webhookId);
}

/**
 * Clears processed webhooks (useful for unit testing).
 */
export function clearProcessedWebhooks(): void {
  processedWebhooksMemory.clear();
}

/**
 * Maps carrier/Shiprocket raw status strings to canonical Avsaraa order statuses.
 * Explicitly rejects negative outcomes (e.g. UNDELIVERED, RTO DELIVERED, CANCELLATION FAILED)
 * from triggering Delivered/Paid settlement or premature Cancelled stock restoration.
 */
export function mapShiprocketStatusToOrderStatus(rawStatus: string | null | undefined): string | null {
  const status = String(rawStatus || "").trim().toUpperCase();
  if (!status) return null;

  // Reject negative delivery / return / failed cancellation outcomes before positive checks
  if (
    status.includes("UNDELIVERED") ||
    status.includes("NOT DELIVERED") ||
    status.includes("FAILED") ||
    status.includes("RTO") ||
    status.includes("RETURN") ||
    status.includes("NDR") ||
    status.includes("LOST") ||
    status.includes("DAMAGED") ||
    status.includes("CANCEL REQUEST")
  ) {
    return null;
  }

  if (status === "DELIVERED" || status === "SHIPMENT DELIVERED") {
    return "Delivered";
  }

  if (status.includes("OUT FOR DELIVERY")) {
    return "Out for Delivery";
  }

  if (
    status.includes("IN TRANSIT") ||
    status.includes("DISPATCHED") ||
    status.includes("PICKED UP") ||
    status.includes("SHIPPED")
  ) {
    return "Dispatched";
  }

  if (
    status.includes("MANIFEST") ||
    status.includes("AWB ASSIGNED") ||
    status.includes("PROCESSING")
  ) {
    return "Processing";
  }

  if (
    status === "CANCELLED" ||
    status === "CANCELED" ||
    status === "ORDER CANCELLED" ||
    status === "SHIPMENT CANCELLED" ||
    status === "CANCELLED BEFORE PICKUP"
  ) {
    return "Cancelled";
  }

  return null;
}
