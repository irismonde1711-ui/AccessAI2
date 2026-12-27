import { createClient } from "@/lib/supabase/server";
import { paypalAccessToken, paypalApiBase } from "@/lib/paypal/api";
import { monthlyPlanId } from "@/lib/paypal/plan";

// Starts a recurring subscription. Created here rather than in the browser so
// the plan and the account it belongs to are both fixed server-side: custom_id
// carries the user through every future renewal, which is how a payment that
// arrives in a month's time still finds the right account.
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "Log in before subscribing." }, { status: 401 });

  const token = await paypalAccessToken();
  const planId = token ? await monthlyPlanId() : null;
  if (!token || !planId) {
    return Response.json({ error: "Payments are not configured." }, { status: 503 });
  }

  const res = await fetch(`${paypalApiBase()}/v1/billing/subscriptions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      // Stops a double-click creating two subscriptions for one person.
      "PayPal-Request-Id": `accessai2-sub-${user.id}`,
    },
    body: JSON.stringify({
      plan_id: planId,
      custom_id: user.id,
      subscriber: { email_address: user.email ?? undefined },
      application_context: {
        brand_name: "AccessAI2",
        shipping_preference: "NO_SHIPPING",
        user_action: "SUBSCRIBE_NOW",
        payment_method: { payer_selected: "PAYPAL", payee_preferred: "IMMEDIATE_PAYMENT_REQUIRED" },
      },
    }),
  });

  const subscription = await res.json();
  if (!res.ok || !subscription.id) {
    console.error(`[paypal] create subscription failed: ${res.status}`, JSON.stringify(subscription).slice(0, 500));
    return Response.json({ error: "PayPal could not start the subscription." }, { status: 502 });
  }

  return Response.json({ id: subscription.id });
}
