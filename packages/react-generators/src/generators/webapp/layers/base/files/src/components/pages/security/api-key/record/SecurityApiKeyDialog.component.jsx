import { useMemo } from "react";
import { EntityRecordDialog } from "@link-loom/react-sdk";

import { useCopy, useLocale } from "@i18n/index";
import useCurrentUser from "@hooks/useCurrentUser.hook";
import SecurityApiKeyService from "@services/security/api-key/security-api-key.service";
import SecurityApiKeyRecordComponent from "./SecurityApiKeyRecord.component";
import { recordUrl } from "../security-api-key.utils";

/**
 * The API key over its list, driven by the address: ?id=<id> opens it and ?new=1 opens a new one. Closing with
 * unsaved changes asks first.
 */
function SecurityApiKeyDialogComponent({ onChanged, onSecret }) {
  // -----------------------------------------------------
  // 1. Hooks
  // -----------------------------------------------------
  const copy = useCopy();
  const { locale } = useLocale();
  const { organizationId } = useCurrentUser();
  const service = useMemo(() => new SecurityApiKeyService(), []);

  // -----------------------------------------------------
  // 7. Render
  // -----------------------------------------------------
  return (
    <EntityRecordDialog
      entityType="security-api-key"
      section={copy.security.apiKey.plural}
      loadRecord={(id) => service.read({ id, organizationId })}
      onChanged={onChanged}
      linkOf={(record) => recordUrl(record.id)}
      locale={locale}
      renderRecord={(context) => <SecurityApiKeyRecordComponent {...context} onSecret={onSecret} />}
    />
  );
}

export default SecurityApiKeyDialogComponent;
