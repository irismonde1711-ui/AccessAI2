-- Pro was a one-off $29 capture: the money came in once and the user had to
-- come back and pay again by hand every month. PayPal's Subscriptions API
-- bills on its own schedule after a single consent, so a subscription id has
-- to be stored alongside the order id and renewals matched against it.
alter table subscriptions add column if not exists paypal_subscription_id text;

create unique index if not exists subscriptions_paypal_subscription_id_key
  on subscriptions (paypal_subscription_id)
  where paypal_subscription_id is not null;

-- A subscription PayPal has stopped billing is not the same as one that simply
-- ran out of paid days, and the difference decides whether we ask the user to
-- renew or to re-authorise.
alter table subscriptions drop constraint if exists subscriptions_status_check;
alter table subscriptions add constraint subscriptions_status_check
  check (status in ('active','expired','cancelled','suspended'));
