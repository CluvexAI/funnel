// Client Portals — order capture shared by the public shop, the WhatsApp simulator,
// the PWA and table-QR flows (§10 Orders). The shop can CREATE orders only; it can
// never read them back (CP-7).

import { pwywPrice } from "./pwyw";
import { pushAudit } from "./audit";
import { pushNotification } from "./notifications";
import { findSettings, uid } from "./store";
import type {
  FulfillmentType,
  OrderChannel,
  PaymentMethod,
  PortalCustomer,
  PortalOrder,
  PortalOrderItem,
  PortalsDb,
} from "./types";

export interface PlaceOrderInput {
  portalId: string;
  channel: OrderChannel;
  /** `amount` is the price the buyer chose for a pay-what-you-want item; ignored for any other item. */
  items: { productId: string; qty: number; notes?: string; amount?: number }[];
  customer: { name: string; phone: string; whatsapp?: string; email?: string };
  fulfillmentType: FulfillmentType;
  paymentMethod: PaymentMethod;
  address?: { line1?: string; city?: string; zip?: string; phone?: string };
  notes?: string;
  now?: number;
}

export type PlaceOrderResult =
  | { ok: true; order: PortalOrder; customer: PortalCustomer }
  | { ok: false; error: string };

export function placeOrder(db: PortalsDb, input: PlaceOrderInput): PlaceOrderResult {
  const now = input.now ?? Date.now();
  const settings = findSettings(db, input.portalId);
  const products = db.products.filter((p) => p.portalId === input.portalId);

  const items: PortalOrderItem[] = [];
  for (const line of input.items) {
    const product = products.find((p) => p.id === line.productId && p.isAvailable);
    if (!product) return { ok: false, error: "An item in the cart is no longer available." };
    const qty = Math.max(1, Math.trunc(line.qty) || 1);
    // An Online Store sells at the fixed price: a pay-what-you-want range saved on a product is ignored there.
    const priced = db.portals.find((p) => p.id === input.portalId)?.storeOnly === true ? { ok: true as const, price: product.price } : pwywPrice(product.payWhatYouWant, product.price, line.amount, product.name);
    if (!priced.ok) return { ok: false, error: priced.error };
    items.push({ productId: product.id, name: product.name, qty, price: priced.price, notes: line.notes });
  }
  if (items.length === 0) return { ok: false, error: "The cart is empty." };

  const subtotal = items.reduce((sum, i) => sum + i.price * i.qty, 0);
  const tax = 0; // tax rates are configured per portal in a later phase
  const deliveryFee =
    input.fulfillmentType === "delivery"
      ? settings && settings.delivery.freeAbove != null && subtotal >= settings.delivery.freeAbove
        ? 0
        : settings?.delivery.fee ?? 0
      : 0;
  const total = subtotal + tax + deliveryFee;

  // Customer upsert by phone — WhatsApp/web/app orders accumulate into one list (§10).
  let customer = db.customers.find((c) => c.portalId === input.portalId && c.phone === input.customer.phone);
  if (!customer) {
    customer = {
      id: uid("cus"),
      portalId: input.portalId,
      name: input.customer.name,
      phone: input.customer.phone,
      whatsapp: input.customer.whatsapp ?? "",
      email: input.customer.email ?? "",
      channel: input.channel,
      optedIn: input.channel === "whatsapp",
      notes: "",
      createdAt: now,
    };
    db.customers.push(customer);
  } else {
    if (input.customer.name && customer.name !== input.customer.name) {
      customer.name = input.customer.name;
    }
    if (input.customer.whatsapp && customer.whatsapp !== input.customer.whatsapp) {
      customer.whatsapp = input.customer.whatsapp;
    }
  }

  const order: PortalOrder = {
    id: uid("ord"),
    portalId: input.portalId,
    customerId: customer.id,
    channel: input.channel,
    items,
    subtotal,
    tax,
    deliveryFee,
    total,
    paymentMethod: input.paymentMethod,
    paymentStatus: "pending",
    fulfillmentType: input.fulfillmentType,
    address: input.fulfillmentType === "delivery" ? (input.address ?? null) : null,
    status: "new",
    notes: input.notes ?? "",
    createdAt: now,
    updatedAt: now,
  };
  db.orders.push(order);

  // Owner alert (§13 — new order trigger).
  if (settings?.notifications.newOrderAlerts !== false) {
    pushNotification(db, {
      portalId: input.portalId,
      agencyId: db.portals.find((p) => p.id === input.portalId)?.agencyId ?? "",
      channel: "inapp",
      template: "new_order",
      recipient: "owner",
      subject: `New order ${order.id.slice(-6)} — ₹${order.total}`,
      body: `${items.length} item(s) via ${input.channel} · ${input.fulfillmentType} · ${input.paymentMethod.toUpperCase()}`,
      now,
    });
    if (settings?.notifications.whatsapp) {
      pushNotification(db, {
        portalId: input.portalId,
        agencyId: db.portals.find((p) => p.id === input.portalId)?.agencyId ?? "",
        channel: "whatsapp",
        template: "new_order_owner",
        recipient: db.portals.find((p) => p.id === input.portalId)?.phone ?? "",
        subject: "New order alert",
        body: `🛒 New order ${order.id.slice(-6)} — ₹${order.total} (${input.channel}). Open your dashboard to confirm.`,
        now,
      });
    }
  }

  pushAudit(db, {
    portalId: input.portalId,
    agencyId: db.portals.find((p) => p.id === input.portalId)?.agencyId ?? "",
    actorType: "owner",
    actorId: `customer:${customer.id}`,
    action: "portal.updated",
    details: { event: "order.placed", orderId: order.id, channel: input.channel, total },
    now,
  });

  return { ok: true, order, customer };
}

const TRANSITIONS: Record<string, string[]> = {
  new: ["confirmed", "cancelled"],
  confirmed: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
};

export function canTransition(from: string, to: string): boolean {
  return (TRANSITIONS[from] ?? []).includes(to);
}

export function transitionOrder(
  db: PortalsDb,
  orderId: string,
  to: PortalOrder["status"],
  now: number,
): { ok: true; order: PortalOrder } | { ok: false; error: string } {
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) return { ok: false, error: "Order not found." };
  if (!canTransition(order.status, to)) {
    return { ok: false, error: `Can't move an order from ${order.status} to ${to}.` };
  }
  order.status = to;
  order.updatedAt = now;
  if (to === "delivered") order.paymentStatus = order.paymentMethod === "cod" ? "paid" : order.paymentStatus;
  return { ok: true, order };
}
