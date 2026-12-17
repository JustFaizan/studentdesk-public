import { createMiddleware } from "@tanstack/react-start";
import { isFeatureEnabled, type FeatureId } from "@/config/features";

/** Throws a standardized HTTP 503 "Feature Disabled" when the feature is switched off. */
export async function assertFeatureEnabled(id: FeatureId) {
  if (isFeatureEnabled(id)) return;
  throw new Error("Feature Disabled");
}

/** Middleware form of the same guard — add to a server function's `.middleware([...])` list. */
export const featureGuard = (id: FeatureId) =>
  createMiddleware({ type: "function" }).server(async ({ next }) => {
    if (!isFeatureEnabled(id)) {
      throw new Error("Feature Disabled");
    }
    return next();
  });