import { OnPageLoaded, usePageMeta } from "@link-loom/react-sdk";

import { useCopy } from "@i18n/index";
import { appPath } from "@utils/paths.utils";
import SecurityApiKeyListComponent from "@components/pages/security/api-key/list/SecurityApiKeyList.component";

export default function SecurityApiKeyListPage() {
  const copy = useCopy();
  usePageMeta({
    title: copy.security.apiKey.plural,
    breadcrumb: [{ label: copy.management.title, to: appPath("/management") }],
  });

  return (
    <>
      <SecurityApiKeyListComponent />
      <OnPageLoaded />
    </>
  );
}
