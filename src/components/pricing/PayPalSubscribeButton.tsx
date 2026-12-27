"use client";

import Script from "next/script";
import { useCallback, useRef, useState } from "react";
import { trackPurchase } from "@/lib/analytics/ads";
import { PLAN_PRICE } from "@/lib/data/subscription";

type PayPalButtons = (opts: {
  style?: Record<string, string | number>;
  createSubscription: () => Promise<string>;
  onApprove: (data: { subscriptionID?: string | null }) => Promise<void>;
  onCancel?: () => void;
  onError?: (err: unknown) => void;
}) => { render: (target: HTMLElement) => Promise<void> };

declare global {
  interface Window {
    paypal?: { Buttons: PayPalButtons };
  }
}

const CLIENT_ID = process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID;

// Pro is a recurring plan, not a one-off payment: the subscriber agrees once
// and PayPal charges them every month from then on. The subscription is
// created against our own API rather than a hosted button so it is tied to
// the signed-in account, which is what lets a renewal arriving next month
// find the right person.
export function PayPalSubscribeButton({
  onSuccess,
}: {
  onSuccess: (expiresAt: string) => void;
}) {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rendered = useRef(false);
  const hostRef = useRef<HTMLDivElement | null>(null);

  const mount = useCallback(
    (host: HTMLDivElement | null) => {
      if (!host || rendered.current || !window.paypal) return;
      rendered.current = true;

      window.paypal
        .Buttons({
          style: { shape: "pill", color: "gold", label: "subscribe", height: 45 },
          createSubscription: async () => {
            setError(null);
            const res = await fetch("/api/paypal/subscriptions", { method: "POST" });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error ?? "Could not start the subscription.");
            return data.id as string;
          },
          onApprove: async ({ subscriptionID }) => {
            if (!subscriptionID) {
              setError("PayPal did not return a subscription. Please try again.");
              return;
            }
            setBusy(true);
            try {
              const res = await fetch("/api/paypal/subscriptions/activate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ subscriptionId: subscriptionID }),
              });
              const data = await res.json().catch(() => ({}));
              if (!res.ok) throw new Error(data.error ?? "The subscription did not start.");
              // Reported here rather than on the confirmation screen: this is
              // the one point that runs exactly once per new subscriber. Later
              // renewals are not sign-ups and are deliberately not counted.
              trackPurchase(subscriptionID, Number(PLAN_PRICE));
              onSuccess(data.expiresAt as string);
            } catch (err) {
              setError(
                err instanceof Error
                  ? `${err.message} If you were charged, contact support and we'll sort it out.`
                  : "Something went wrong finishing the payment.",
              );
            } finally {
              setBusy(false);
            }
          },
          onCancel: () => setError(null),
          onError: () => setError("PayPal could not process that. Please try again."),
        })
        .render(host)
        .then(() => setReady(true))
        .catch(() => setError("PayPal could not load. Please refresh and try again."));
    },
    [onSuccess],
  );

  if (!CLIENT_ID) {
    return (
      <button
        disabled
        className="w-full rounded-full bg-teal/40 py-3 text-sm font-semibold text-white"
        title="PayPal isn't configured yet"
      >
        Subscribe (coming soon)
      </button>
    );
  }

  return (
    <>
      <Script
        src={`https://www.paypal.com/sdk/js?client-id=${CLIENT_ID}&currency=AUD&vault=true&intent=subscription&disable-funding=venmo,paylater`}
        strategy="afterInteractive"
        onReady={() => mount(hostRef.current)}
      />
      <div
        ref={(node) => {
          hostRef.current = node;
          mount(node);
        }}
      />
      {!ready && !error && (
        <button disabled className="w-full rounded-full bg-teal/40 py-3 text-sm font-semibold text-white">
          Loading…
        </button>
      )}
      {busy && (
        <p className="mt-2 text-center text-xs text-muted-grey dark:text-white/50">
          Setting up your subscription…
        </p>
      )}
      {error && <p className="mt-2 text-center text-xs text-red-500">{error}</p>}
    </>
  );
}
