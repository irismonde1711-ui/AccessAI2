// The billing plan that makes Pro recur.
//
// A PayPal subscription needs a Product and a Plan to exist in the merchant
// account before anyone can subscribe. Both are created once and then reused
// for ever, so the id is read from the environment when it has been set and
// otherwise looked up by name — created only when the lookup finds nothing.
// Looking up first matters: creating blindly on each cold start would leave
// the account littered with duplicate plans, each billing someone.

import { paypalAccessToken, paypalApiBase } from "./api";
import { PLAN_CURRENCY, PLAN_PRICE } from "@/lib/data/subscription";

const PRODUCT_NAME = "AccessAI2 Pro";
const PLAN_NAME = `AccessAI2 Pro — monthly ${PLAN_CURRENCY} ${PLAN_PRICE}`;

let cachedPlanId: string | null = null;

type PayPalList = { products?: Array<{ id: string; name: string }>; plans?: Array<{ id: string; name: string; status: string }> };

async function call(token: string, path: string, init?: RequestInit) {
  const res = await fetch(`${paypalApiBase()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`[paypal] ${init?.method ?? "GET"} ${path} -> ${res.status}`, JSON.stringify(json).slice(0, 400));
    return null;
  }
  return json;
}

async function findOrCreateProduct(token: string): Promise<string | null> {
  const list: PayPalList | null = await call(token, "/v1/catalogs/products?page_size=20");
  const existing = list?.products?.find((p) => p.name === PRODUCT_NAME);
  if (existing) return existing.id;

  const created = await call(token, "/v1/catalogs/products", {
    method: "POST",
    // A retry must not create a second product.
    headers: { "PayPal-Request-Id": "accessai2-product-v1" },
    body: JSON.stringify({
      name: PRODUCT_NAME,
      description: "Unlimited use of the AccessAI2 compliance assistant.",
      type: "SERVICE",
      category: "SOFTWARE",
    }),
  });
  return created?.id ?? null;
}

/** The id of the live monthly plan, creating the plan the first time. */
export async function monthlyPlanId(): Promise<string | null> {
  if (process.env.PAYPAL_PLAN_ID) return process.env.PAYPAL_PLAN_ID;
  if (cachedPlanId) return cachedPlanId;

  const token = await paypalAccessToken();
  if (!token) return null;

  const productId = await findOrCreateProduct(token);
  if (!productId) return null;

  const list: PayPalList | null = await call(
    token,
    `/v1/billing/plans?product_id=${encodeURIComponent(productId)}&page_size=20`,
  );
  const existing = list?.plans?.find((p) => p.name === PLAN_NAME && p.status === "ACTIVE");
  if (existing) {
    cachedPlanId = existing.id;
    return cachedPlanId;
  }

  const created = await call(token, "/v1/billing/plans", {
    method: "POST",
    headers: { "PayPal-Request-Id": `accessai2-plan-${PLAN_CURRENCY}-${PLAN_PRICE}` },
    body: JSON.stringify({
      product_id: productId,
      name: PLAN_NAME,
      status: "ACTIVE",
      billing_cycles: [
        {
          frequency: { interval_unit: "MONTH", interval_count: 1 },
          tenure_type: "REGULAR",
          sequence: 1,
          // Zero means "until it is cancelled", which is the whole point.
          total_cycles: 0,
          pricing_scheme: { fixed_price: { value: PLAN_PRICE, currency_code: PLAN_CURRENCY } },
        },
      ],
      payment_preferences: {
        auto_bill_outstanding: true,
        setup_fee_failure_action: "CANCEL",
        // PayPal retries a failed charge on the next two cycles before giving up.
        payment_failure_threshold: 2,
      },
    }),
  });

  cachedPlanId = created?.id ?? null;
  return cachedPlanId;
}
