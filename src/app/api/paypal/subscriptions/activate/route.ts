import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { paypalAccessToken, paypalApiBase } from "@/lib/paypal/api";
import { grantSubscription } from "@/lib/data/subscription";

// Unlocks Pro the moment the user finishes approving, rather than making them
// wait on a webhook that may be seconds or minutes behind.
//
// The subscription is re-read from PayPal instead of trusted from the browser:
// an id posted here means nothing until PayPal says it is active and says it
// belongs to this account.
const LIVE_STATUSES = new Set(["ACTIVE", "APPROVED"]);

export async function POST(request: Request) {
  const { subscriptionId } = await request.json().catch(() => ({ subscriptionId: null }));
  if (typeof subscriptionId !== "string" || !subscriptionId) {
    return Response.json({ error: "subscriptionId is required" }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "Log in before subscribing." }, { status: 401 });

  const token = await paypalAccessToken();
  if (!token) return Response.json({ error: "Payments are not configured." }, { status: 503 });

  const res = await fetch(
    `${paypalApiBase()}/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const subscription = await res.json();
  if (!res.ok || !LIVE_STATUSES.has(subscription.status)) {
    console.error(`[paypal] subscription not active: ${res.status}`, JSON.stringify(subscription).slice(0, 400));
    return Response.json({ error: "That subscription is not active." }, { status: 402 });
  }

  if (subscription.custom_id && subscription.custom_id !== user.id) {
    return Response.json({ error: "That subscription belongs to another account." }, { status: 409 });
  }

  const admin = createAdminClient();
  const { data: claimed } = await admin
    .from("subscriptions")
    .select("user_id")
    .eq("paypal_subscription_id", subscriptionId)
    .maybeSingle();
  if (claimed && claimed.user_id !== user.id) {
    return Response.json({ error: "That subscription is already linked to another account." }, { status: 409 });
  }

  const expiresAt = await grantSubscription(admin, user.id, {
    subscriptionId,
    payerEmail: subscription.subscriber?.email_address ?? null,
    amount: subscription.billing_info?.last_payment?.amount?.value ?? null,
    currency: subscription.billing_info?.last_payment?.amount?.currency_code ?? null,
  });

  return Response.json({ ok: true, expiresAt });
}
