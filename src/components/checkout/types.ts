import type { Order } from "@/types/order";

export interface CheckoutAddressItem {
  id: string;
  user_id: string;
  address_type: string;
  recipient_name: string;
  phone_number: string;
  email?: string | null;
  address_line1: string;
  address_line2?: string | null;
  landmark?: string | null;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  is_default: boolean;
}

export interface NewAddressDraft {
  recipient_name: string;
  phone_number: string;
  email: string;
  address_line1: string;
  address_line2: string;
  landmark: string;
  city: string;
  state: string;
  postal_code: string;
  address_type: string;
  is_default: boolean;
}

export interface RazorpaySandboxData {
  orderId: string;
  orderNumber: string;
  razorpayOrderId: string;
  amount: number;
  paymentId: string;
  signature: string;
  order: Order;
}

export interface AppliedGiftCardState {
  code: string;
  availableBalance: number;
}
