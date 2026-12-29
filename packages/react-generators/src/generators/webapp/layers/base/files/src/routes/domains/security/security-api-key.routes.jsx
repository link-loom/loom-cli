import { lazy } from "react";
import { Route } from "react-router-dom";

const SecurityApiKeyListPage = lazy(() => import("@pages/security/SecurityApiKeyList.page"));
const SecurityApiKeyDetailPage = lazy(() => import("@pages/security/SecurityApiKeyDetail.page"));

/** API keys: the list (the record opens over it with ?id=) and each one's own page. */
export default function SecurityApiKeyRoutes() {
  return (
    <>
      <Route path="security/api-keys" element={<SecurityApiKeyListPage />} />
      <Route path="security/api-keys/:id" element={<SecurityApiKeyDetailPage />} />
    </>
  );
}
