import { createAdminClient } from "@/lib/supabase/admin";
import { verifyWebhookSignature } from "@/lib/paypal/verify";
import { grantSubscription, markSubscriptionStopped } from "@/lib/data/subscription";

// Grants/renews access when a PayPal payment completes (spec §7.2).
//
// Every event is checked against PayPal's verification endpoint first. This
// fails closed: an unverified event grants nothing, because the alternative is
// letting anyone who finds this URL name an email address and award themselves
// a paid plan. A rejected event still returns 200 so PayPal stops retrying.
export async function POST(request: Request) {
  // Read once as text: verification needs the body exactly as delivered.
  const rawBody = await request.text();

  const verification = await verifyWebhookSignature(request.headers, rawBody);
  if (!verification.verified) {
    console.error(`[paypal] rejected webhook (${verification.reason})`);
    return Response.json({ ok: true, verified: false }, { status: 202 });
  }

  const body = (() => {
    try {
      return JSON.parse(rawBody);
    } catch {
      return null;
    }
  })();

  if (!body) return Response.json({ ok: true });

  const resource = body.resource ?? {};
  const admin = createAdminClient();

  // ---- Recurring plans -------------------------------------------------
  //
  // This is the half that makes the money arrive on its own. The first charge
  // is usually already granted by the activate call while the user is still
  // on the page; every charge after that arrives only here, a month apart,
  // with nobody watching.
  switch (body.event_type) {
    case "BILLING.SUBSCRIPTION.ACTIVATED": {
      const subscriptionId: string | undefined = resource.id;
      const userId: string | undefined = resource.custom_id;
      if (!subscriptionId || !userId) return Response.json({ ok: true });
      await grantSubscription(admin, userId, {
        subscriptionId,
        payerEmail: resource.subscriber?.email_address ?? null,
      });
      return Response.json({ ok: true, granted: "subscription" });
    }

    case "PAYMENT.SALE.COMPLETED": {
      // A renewal. The sale names its subscription, not its subscriber, so
      // the account is found through the row the first payment wrote.
      const subscriptionId: string | undefined = resource.billing_agreement_id;
      if (!subscriptionId) break; // not a subscription payment; fall through

      const { data: row } = await admin
        .from("subscriptions")
        .select("user_id")
        .eq("paypal_subscription_id", subscriptionId)
        .maybeSingle();
      if (!row?.user_id) {
        console.error(`[paypal] renewal for unknown subscription ${subscriptionId}`);
        return Response.json({ ok: true });
      }

      await grantSubscription(admin, row.user_id, {
        subscriptionId,
        amount: resource.amount?.total ?? null,
        currency: resource.amount?.currency ?? null,
      });
      return Response.json({ ok: true, renewed: true });
    }

    case "BILLING.SUBSCRIPTION.CANCELLED":
    case "BILLING.SUBSCRIPTION.SUSPENDED":
    case "BILLING.SUBSCRIPTION.EXPIRED":
    case "BILLING.SUBSCRIPTION.PAYMENT.FAILED": {
      const subscriptionId: string | undefined = resource.id;
      if (!subscriptionId) return Response.json({ ok: true });
      const status =
        body.event_type === "BILLING.SUBSCRIPTION.EXPIRED"
          ? "expired"
          : body.event_type === "BILLING.SUBSCRIPTION.CANCELLED"
            ? "cancelled"
            : "suspended";
      // The days already paid for are not taken back; PayPal simply stops
      // charging, and access lapses when the time runs out.
      await markSubscriptionStopped(admin, subscriptionId, status);
      return Response.json({ ok: true, stopped: status });
    }
  }

  // ---- One-off payments ------------------------------------------------
  //
  // Kept for everyone who bought before the plan went recurring.
  if (body.event_type !== "PAYMENT.CAPTURE.COMPLETED") {
    return Response.json({ ok: true });
  }

  const payerEmail: string | undefined = resource.payer?.email_address;
  const orderId: string | undefined = resource.supplementary_data?.related_ids?.order_id;
  const amount: string | undefined = resource.amount?.value;
  const currency: string | undefined = resource.amount?.currency_code;

  if (!payerEmail) {
    return Response.json({ ok: true });
  }

  const { data: userId } = await admin.rpc("find_user_id_by_email", {
    p_email: payerEmail,
  });

  if (!userId) {
    // No matching account — nothing to link the payment to. Still ack so
    // PayPal doesn't retry.
    return Response.json({ ok: true });
  }

  // Checkout normally grants access during the capture call, while the user is
  // still on the page. Re-running it here is harmless: the same order id is
  // recognised and the row is simply rewritten.
  const { data: claimed } = orderId
    ? await admin
        .from("subscriptions")
        .select("user_id, expires_at")
        .eq("paypal_order_id", orderId)
        .maybeSingle()
    : { data: null };
  if (claimed) return Response.json({ ok: true, alreadyGranted: true });

  await grantSubscription(admin, userId, { orderId, payerEmail, amount, currency });

  return Response.json({ ok: true });
}
