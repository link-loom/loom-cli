import { Box, IconButton, Tooltip } from "@mui/material";
import { RadioButtonChecked as StatusIcon } from "@mui/icons-material";
import { StatusSelector } from "@link-loom/react-sdk";

import { SCOPES } from "../security-api-key.utils";
import { useCopy } from "@i18n/index";

const SHOWN_PERMISSIONS = 2;

/** The name of a key behind the selector of its status, as the other lists show theirs. */
export function ApiKeyName({ entity, statuses, onStatusChange }) {
  // -----------------------------------------------------
  // 1. Hooks
  // -----------------------------------------------------
  const copy = useCopy();

  // -----------------------------------------------------
  // 4. Configs / Constants
  // -----------------------------------------------------
  const expired = Boolean(entity.expires_at) && Number(entity.expires_at) <= Date.now();

  // -----------------------------------------------------
  // 7. Render
  // -----------------------------------------------------
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, height: "100%", minWidth: 0 }}>
      {entity.status?.name === "deleted" ? (
        <Tooltip title={entity.status.title}>
          <IconButton
            component="span"
            size="small"
            disableRipple
            aria-label={entity.status.title}
            sx={{ color: entity.status.color }}
          >
            <StatusIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      ) : (
        <StatusSelector
          status={entity.status || {}}
          statuses={statuses}
          size="small"
          label={entity.status?.title}
          statusSelected={(status) => onStatusChange(entity, status)}
        />
      )}
      <span className="text-truncate fw-semibold">{entity.name}</span>
      {expired && <span className="text-muted small flex-shrink-0">{copy.security.apiKey.expired}</span>}
    </Box>
  );
}

/** What a key may do, as `Resource.Action` in plain text; the ones that do not fit are counted. */
export function ApiKeyPermissions({ scopes }) {
  // -----------------------------------------------------
  // 1. Hooks
  // -----------------------------------------------------
  const copy = useCopy();

  // -----------------------------------------------------
  // 4. Configs / Constants
  // -----------------------------------------------------
  const granted = Object.entries(SCOPES)
    .filter(([, scope]) => scopes?.includes(scope))
    .map(([permission]) => copy.security.apiKey.permissions[`${permission}Code`]);
  const hidden = granted.length - SHOWN_PERMISSIONS;

  // -----------------------------------------------------
  // 7. Render
  // -----------------------------------------------------
  return (
    <Tooltip title={granted.join(", ")}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, height: "100%", minWidth: 0 }}>
        <span className="text-truncate">{granted.slice(0, SHOWN_PERMISSIONS).join(", ")}</span>
        {hidden > 0 && <span className="text-muted small flex-shrink-0">{`+${hidden}`}</span>}
      </Box>
    </Tooltip>
  );
}
