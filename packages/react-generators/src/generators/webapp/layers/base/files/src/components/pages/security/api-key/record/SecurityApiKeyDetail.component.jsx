import { useMemo } from "react";
import { useParams } from "react-router-dom";
import { Box, CircularProgress } from "@mui/material";
import { EmptyState, useEntityRecord } from "@link-loom/react-sdk";

import { useCopy } from "@i18n/index";
import useCurrentUser from "@hooks/useCurrentUser.hook";
import SecurityApiKeyService from "@services/security/api-key/security-api-key.service";
import SecurityApiKeyRecordComponent from "./SecurityApiKeyRecord.component";
import { recordUrl } from "../security-api-key.utils";

/** The page of one API key. */
function SecurityApiKeyDetailComponent() {
  // -----------------------------------------------------
  // 1. Hooks
  // -----------------------------------------------------
  const { id } = useParams();
  const copy = useCopy();
  const { organizationId } = useCurrentUser();
  const service = useMemo(() => new SecurityApiKeyService(), []);
  const { record, loading, error, reload } = useEntityRecord((recordId) => service.read({ id: recordId, organizationId }), id);
  const entityCopy = copy.security.apiKey;

  // -----------------------------------------------------
  // 7. Render
  // -----------------------------------------------------
  if (loading) {
    return (
      <Box className="stos-tab-state" role="status" aria-label={copy.common.loading}>
        <CircularProgress size={24} />
      </Box>
    );
  }

  return (
    <section className="container-fluid my-4 px-4">
      <article className="card shadow">
        <section className="card-body">
          {error && (
            <EmptyState
              variant="error"
              title={entityCopy.loadError}
              description={error.message || entityCopy.actionFailed}
              action={{ label: entityCopy.retry, onClick: reload }}
            />
          )}
          {!error && !record && <EmptyState title={entityCopy.notFound} />}
          {!error && record && (
            <SecurityApiKeyRecordComponent
              key={record.id}
              record={record}
              copyLinkPath={recordUrl(record.id)}
              onChanged={reload}
            />
          )}
        </section>
      </article>
    </section>
  );
}

export default SecurityApiKeyDetailComponent;
