import { normalizePhoneNumber } from "./phoneUtils.ts";

export interface WhatsAppDispatchResult {
  success: boolean;
  messageId?: string;
  error?: string;
  simulated?: boolean;
}

export interface SendWhatsAppOtpPayload {
  to: string;
  otp: string;
}

export interface SendWhatsAppRestockPayload {
  to: string;
  productName: string;
  variantLabel?: string;
  priceText?: string;
  productUrl?: string;
}

function validateWhatsAppRecipient(to: string): {
  ok: true;
  cleanE164: string;
  digitsOnly: string;
} | {
  ok: false;
  error: string;
} {
  const validation = normalizePhoneNumber(to);
  if (!validation.isValid) {
    return {
      ok: false,
      error: validation.error || "Invalid mobile number for WhatsApp dispatch.",
    };
  }

  const cleanE164 = validation.normalized;
  const digitsOnly = cleanE164.replace(/\D/g, "");
  const businessSenderDigits = (process.env.WHATSAPP_SENDER_PHONE || "919429243344").replace(/\D/g, "");
  if (digitsOnly === businessSenderDigits || digitsOnly === "919429243344") {
    return {
      ok: false,
      error: "Cannot send verification OTP to the business sender number. Please use a patron mobile number.",
    };
  }
  return { ok: true, cleanE164, digitsOnly };
}

/**
 * Sends a WhatsApp Back-in-Stock alert via Meta WhatsApp Cloud API, Twilio WhatsApp,
 * or simulated mode when provider credentials are not configured.
 */
export async function sendWhatsAppRestockAlert(
  payload: SendWhatsAppRestockPayload
): Promise<WhatsAppDispatchResult> {
  const recipient = validateWhatsAppRecipient(payload.to);
  if (!recipient.ok) {
    return { success: false, error: recipient.error };
  }

  const { cleanE164, digitsOnly } = recipient;
  const metaToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const metaPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const restockTemplate = process.env.WHATSAPP_RESTOCK_TEMPLATE_NAME?.trim();
  const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const twilioAuth = process.env.TWILIO_AUTH_TOKEN?.trim();
  const twilioFrom = process.env.TWILIO_WHATSAPP_FROM?.trim() || "whatsapp:+14155238886";

  const detailSuffix = payload.variantLabel ? ` (${payload.variantLabel})` : "";
  const priceSuffix = payload.priceText ? ` at ${payload.priceText}` : "";
  const linkSuffix = payload.productUrl ? ` Shop now: ${payload.productUrl}` : "";
  const messageText = `Good news from AVSARAA! ${payload.productName}${detailSuffix} is back in stock${priceSuffix}.${linkSuffix}`;

  if (!metaToken && !twilioSid) {
    if (process.env.NODE_ENV === "production") {
      return {
        success: false,
        simulated: false,
        error: "WhatsApp messaging gateway is not configured in production.",
      };
    }
    console.info(
      `[WhatsAppService:Simulated] Would send Back-in-Stock WhatsApp to ${cleanE164}: "${messageText}"`
    );
    return {
      success: true,
      simulated: true,
      messageId: `wa_restock_sim_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    };
  }

  if (metaToken && metaPhoneId) {
    try {
      const url = `https://graph.facebook.com/v20.0/${metaPhoneId}/messages`;
      const bodyPayload: Record<string, unknown> = restockTemplate
        ? {
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: digitsOnly,
            type: "template",
            template: {
              name: restockTemplate,
              language: { code: process.env.WHATSAPP_TEMPLATE_LANG || "en" },
              components: [
                {
                  type: "body",
                  parameters: [
                    { type: "text", text: payload.productName },
                    { type: "text", text: payload.variantLabel || "Standard" },
                    ...(payload.productUrl ? [{ type: "text", text: payload.productUrl }] : []),
                  ],
                },
              ],
            },
          }
        : {
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: digitsOnly,
            type: "text",
            text: { body: messageText },
          };

      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${metaToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(bodyPayload),
        signal: AbortSignal.timeout(8000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        return { success: false, error: data.error?.message || `Meta API HTTP ${res.status}` };
      }
      return { success: true, messageId: data.messages?.[0]?.id || `wa_restock_${Date.now()}` };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "WhatsApp dispatch error" };
    }
  }

  if (twilioSid && twilioAuth) {
    try {
      const url = `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`;
      const basicAuth = Buffer.from(`${twilioSid}:${twilioAuth}`).toString("base64");
      const params = new URLSearchParams();
      params.append("To", `whatsapp:${cleanE164}`);
      params.append(
        "From",
        twilioFrom.startsWith("whatsapp:") ? twilioFrom : `whatsapp:${twilioFrom}`
      );
      params.append("Body", messageText);

      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Basic ${basicAuth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
        signal: AbortSignal.timeout(8000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error_code) {
        return { success: false, error: data.message || `Twilio HTTP ${res.status}` };
      }
      return { success: true, messageId: data.sid };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Twilio dispatch error" };
    }
  }

  return { success: false, error: "No configured WhatsApp provider found." };
}

/**
 * Sends a WhatsApp OTP using Meta WhatsApp Cloud API or Twilio WhatsApp API.
 * Gracefully falls back to simulated development mode when WhatsApp credentials are not configured.
 */
export async function sendWhatsAppOtp(
  payload: SendWhatsAppOtpPayload
): Promise<WhatsAppDispatchResult> {
  const { to, otp } = payload;

  const recipient = validateWhatsAppRecipient(to);
  if (!recipient.ok) {
    return {
      success: false,
      error: recipient.error,
    };
  }

  const { cleanE164, digitsOnly } = recipient;

  // 1. Check for Meta WhatsApp Cloud API credentials
  const metaToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const metaPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const templateName = process.env.WHATSAPP_TEMPLATE_NAME?.trim();

  // 2. Check for Twilio WhatsApp credentials
  const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const twilioAuth = process.env.TWILIO_AUTH_TOKEN?.trim();
  const twilioFrom = process.env.TWILIO_WHATSAPP_FROM?.trim() || "whatsapp:+14155238886";

  // Simulation mode only in non-production environments when credentials are absent
  if (!metaToken && !twilioSid) {
    if (process.env.NODE_ENV === "production") {
      console.error("[WhatsAppService:Error] WhatsApp API credentials are not configured in production.");
      return {
        success: false,
        error: "WhatsApp verification service is currently unavailable.",
      };
    }
    console.info(
      `[WhatsAppService:Simulated] Would send WhatsApp OTP "${otp}" to: ${cleanE164}`
    );
    return {
      success: true,
      simulated: true,
      messageId: `wa_sim_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    };
  }

  // A. Meta WhatsApp Business Cloud API (Official Graph API)
  if (metaToken && metaPhoneId) {
    try {
      const url = `https://graph.facebook.com/v20.0/${metaPhoneId}/messages`;

      const buildRequestBody = (includeUrlButton: boolean): Record<string, unknown> => {
        if (!templateName) {
          if (process.env.NODE_ENV === "production") {
            console.warn(
              "[WhatsAppService] Warning: WHATSAPP_TEMPLATE_NAME is not configured. Meta Cloud API rejects freeform text messages initiated to patrons outside the 24-hour service window."
            );
          }
          return {
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: digitsOnly,
            type: "text",
            text: {
              body: `Your Avsaraa Atelier verification code is ${otp}. Valid for 5 minutes. Please do not share this code.`,
            },
          };
        }

        const components: Array<Record<string, unknown>> = [
          {
            type: "body",
            parameters: [{ type: "text", text: otp }],
          },
        ];

        if (includeUrlButton) {
          components.push({
            type: "button",
            sub_type: "url",
            index: "0",
            parameters: [{ type: "text", text: otp }],
          });
        }

        return {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: digitsOnly,
          type: "template",
          template: {
            name: templateName,
            language: { code: process.env.WHATSAPP_TEMPLATE_LANG || "en" },
            components,
          },
        };
      };

      const sendMetaPayload = async (body: Record<string, unknown>) => {
        const res = await fetch(url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${metaToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(8000),
        });
        const data = await res.json().catch(() => ({}));
        return { res, data };
      };

      const configuredHasUrlButton =
        process.env.WHATSAPP_TEMPLATE_HAS_BUTTON === "true" ||
        process.env.WHATSAPP_TEMPLATE_BUTTON === "url";

      let { res, data } = await sendMetaPayload(buildRequestBody(configuredHasUrlButton));

      // Auto-recover if the approved Meta template requires a Copy-Code URL button parameter (#131008)
      const metaDetails = String(data?.error?.error_data?.details || data?.error?.message || "").toLowerCase();
      if (
        (!res.ok || data.error) &&
        templateName &&
        !configuredHasUrlButton &&
        (data?.error?.code === 131008 || metaDetails.includes("button at index 0"))
      ) {
        ({ res, data } = await sendMetaPayload(buildRequestBody(true)));
      } else if (
        (!res.ok || data.error) &&
        templateName &&
        configuredHasUrlButton &&
        (data?.error?.code === 132000 || data?.error?.code === 132012 || metaDetails.includes("button"))
      ) {
        ({ res, data } = await sendMetaPayload(buildRequestBody(false)));
      }

      if (!res.ok || data.error) {
        const errorMsg = data.error?.message || `Meta API HTTP ${res.status}`;
        console.error("[WhatsAppService:MetaError]", errorMsg, data.error);
        return { success: false, error: errorMsg };
      }

      const messageId = data.messages?.[0]?.id || `wa_${Date.now()}`;
      return { success: true, messageId };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "WhatsApp dispatch error";
      console.error("[WhatsAppService:MetaException]", msg);
      return { success: false, error: msg };
    }
  }

  // B. Twilio WhatsApp API
  if (twilioSid && twilioAuth) {
    try {
      const url = `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`;
      const basicAuth = Buffer.from(`${twilioSid}:${twilioAuth}`).toString("base64");

      const params = new URLSearchParams();
      params.append("To", `whatsapp:${cleanE164}`);
      params.append(
        "From",
        twilioFrom.startsWith("whatsapp:") ? twilioFrom : `whatsapp:${twilioFrom}`
      );
      params.append(
        "Body",
        `Your Avsaraa Atelier verification code is ${otp}. Valid for 5 minutes. Please do not share this code.`
      );

      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Basic ${basicAuth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
        signal: AbortSignal.timeout(8000),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error_code) {
        const errorMsg = data.message || `Twilio HTTP ${res.status}`;
        console.error("[WhatsAppService:TwilioError]", errorMsg);
        return { success: false, error: errorMsg };
      }

      return { success: true, messageId: data.sid };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Twilio dispatch error";
      console.error("[WhatsAppService:TwilioException]", msg);
      return { success: false, error: msg };
    }
  }

  return { success: false, error: "No configured WhatsApp provider found." };
}

export interface SendWhatsAppOrderUpdatePayload {
  to: string;
  orderNumber: string;
  statusLabel: string;
  messageText: string;
}

/**
 * Dispatches automated WhatsApp order lifecycle alerts (Confirmed, Dispatched, Delivered, Exchange Approved).
 * Uses configured Meta Cloud API or Twilio WhatsApp API when credentials exist; non-blocking in dev.
 */
export async function sendWhatsAppOrderUpdate(
  payload: SendWhatsAppOrderUpdatePayload
): Promise<WhatsAppDispatchResult> {
  const recipient = validateWhatsAppRecipient(payload.to);
  if (!recipient.ok) {
    return { success: false, error: recipient.error };
  }

  const { cleanE164, digitsOnly } = recipient;
  const metaToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const metaPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const twilioAuth = process.env.TWILIO_AUTH_TOKEN?.trim();
  const twilioFrom = process.env.TWILIO_WHATSAPP_FROM?.trim() || "whatsapp:+14155238886";

  if (!metaToken && !twilioSid) {
    if (process.env.NODE_ENV !== "production") {
      console.info(
        `[WhatsAppOrderUpdate:Simulated] Order #${payload.orderNumber} (${payload.statusLabel}) -> ${cleanE164}: ${payload.messageText}`
      );
      return {
        success: true,
        simulated: true,
        messageId: `wa_order_sim_${Date.now()}`,
      };
    }
    return { success: false, error: "WhatsApp credentials not configured." };
  }

  if (metaToken && metaPhoneId) {
    try {
      const res = await fetch(`https://graph.facebook.com/v20.0/${metaPhoneId}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${metaToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: digitsOnly,
          type: "text",
          text: { body: payload.messageText },
        }),
        signal: AbortSignal.timeout(8000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.error) {
        return { success: false, error: data?.error?.message || `Meta API HTTP ${res.status}` };
      }
      return { success: true, messageId: data?.messages?.[0]?.id || `wa_order_${Date.now()}` };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "WhatsApp order dispatch error" };
    }
  }

  if (twilioSid && twilioAuth) {
    try {
      const params = new URLSearchParams();
      params.append("To", `whatsapp:${cleanE164}`);
      params.append("From", twilioFrom.startsWith("whatsapp:") ? twilioFrom : `whatsapp:${twilioFrom}`);
      params.append("Body", payload.messageText);

      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${twilioSid}:${twilioAuth}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
        signal: AbortSignal.timeout(8000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.error_code) {
        return { success: false, error: data?.message || `Twilio HTTP ${res.status}` };
      }
      return { success: true, messageId: data?.sid };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : "Twilio order dispatch error" };
    }
  }

  return { success: false, error: "No WhatsApp provider available." };
}
