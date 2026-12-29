import { useMemo, useState } from "react";
import { Typography } from "@mui/material";
import { ConfirmDialog } from "@link-loom/react-sdk";

import { useCopy } from "@i18n/index";
import SecurityApiKeyService from "@services/security/api-key/security-api-key.service";

/**
 * The actions of an API key that ask before they run. `pending` is `{ action: "revoke" | "rotate", entity }`;
 * `onDone(entity)` receives the backend's answer (a rotation's carries the new value).
 */
function SecurityApiKeyQuickActionsComponent({ pending, onClose, onDone }) {
  // -----------------------------------------------------
  // 1. Hooks
  // -----------------------------------------------------
  const copy = useCopy();
  const service = useMemo(() => new SecurityApiKeyService(), []);
  const entityCopy = copy.security.apiKey;

  // -----------------------------------------------------
  // 3. UI States
  // -----------------------------------------------------
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");

  // -----------------------------------------------------
  // 4. Configs / Constants
  // -----------------------------------------------------
  const confirmations = { revoke: entityCopy.revokeConfirm, rotate: entityCopy.rotateConfirm };
  const confirmation = pending ? confirmations[pending.action] : null;

  // -----------------------------------------------------
  // 5. Component Functions
  // -----------------------------------------------------
  const close = () => {
    setFailure("");
    onClose();
  };

  const confirm = async () => {
    setBusy(true);
    setFailure("");
    try {
      const entity = await service[pending.action](pending.entity.id);
      onClose();
      onDone(entity);
    } catch (error) {
      setFailure(error.message || entityCopy.actionFailed);
    } finally {
      setBusy(false);
    }
  };

  // -----------------------------------------------------
  // 7. Render
  // -----------------------------------------------------
  return (
    <ConfirmDialog
      open={Boolean(confirmation)}
      title={confirmation?.title}
      description={
        <>
          <Typography variant="body2" component="span" sx={{ display: "block" }}>
            {confirmation?.description}
          </Typography>
          {failure && (
            <Typography variant="body2" component="span" role="alert" sx={{ display: "block", color: "error.main", mt: 1 }}>
              {failure}
            </Typography>
          )}
        </>
      }
      confirmLabel={confirmation?.action}
      cancelLabel={copy.common.cancel}
      danger
      busy={busy}
      onConfirm={confirm}
      onClose={close}
    />
  );
}

export default SecurityApiKeyQuickActionsComponent;
