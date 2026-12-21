// Chooses the payment provider (PAYMENT_PROVIDER=paypal|stripe, default stripe). Both expose the same functions.
import * as S from "./billing.js";
import * as P from "./paypal.js";
const prov = (env) => (env.PAYMENT_PROVIDER === "paypal" ? P : S);
export const providerName = (env) => (env.PAYMENT_PROVIDER === "paypal" ? "paypal" : "stripe");
export const billingEnabled = (env) => prov(env).billingEnabled(env);
export const createCheckout = (env, u, plan) => prov(env).createCheckout(env, u, plan);
export const createCreditsCheckout = (env, u) => prov(env).createCreditsCheckout(env, u);
export const createPortal = (env, u) => prov(env).createPortal(env, u);
export const changePlan = (env, u, plan) => prov(env).changePlan(env, u, plan);
export const setCancel = (env, u, c) => prov(env).setCancel(env, u, c);
export const cancelNow = (env, u) => prov(env).cancelNow(env, u);
export const listInvoices = (env, u) => prov(env).listInvoices(env, u);
