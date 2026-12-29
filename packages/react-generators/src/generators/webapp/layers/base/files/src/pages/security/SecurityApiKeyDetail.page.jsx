import { OnPageLoaded, usePageMeta } from "@link-loom/react-sdk";

import { useCopy } from "@i18n/index";
import { appPath } from "@utils/paths.utils";
import { listPath } from "@components/pages/security/api-key/security-api-key.utils";
import SecurityApiKeyDetailComponent from "@components/pages/security/api-key/record/SecurityApiKeyDetail.component";

export default function SecurityApiKeyDetailPage() {
  const copy = useCopy();
  const entityCopy = copy.security.apiKey;
  usePageMeta({
    title: entityCopy.singular,
    breadcrumb: [
      { label: copy.management.title, to: appPath("/management") },
      { label: entityCopy.plural, to: listPath() },
    ],
  });

  return (
    <>
      <SecurityApiKeyDetailComponent />
      <OnPageLoaded />
    </>
  );
}
