import { env } from "../config/env.js";
import { syncPendingCryptoPaymentOrders } from "../services/payment.service.js";
import { pollPendingCryptoPayments } from "../services/wallet.service.js";

export function startCryptoPaymentPoller() {
  if (env.PAYMENT_PROVIDER !== "crypto_bridge" || env.CRYPTO_PAYMENT_PROVIDER !== "crypto_bridge") return undefined;
  if (!env.CRYPTO_PAYMENT_POLLER_ENABLED) return undefined;
  const intervalMs = Math.max(3000, env.BRIDGE_POLL_INTERVAL_MS);
  const timer = setInterval(() => {
    Promise.all([
      pollPendingCryptoPayments(),
      syncPendingCryptoPaymentOrders()
    ]).catch((error) => {
      console.error("[crypto-payment-poller]", error);
    });
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
