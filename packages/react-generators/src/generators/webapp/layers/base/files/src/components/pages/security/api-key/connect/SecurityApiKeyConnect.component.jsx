import { Box, Button, IconButton, Tooltip, Typography } from "@mui/material";
import { ContentCopyOutlined as CopyIcon } from "@mui/icons-material";
import { PopUp, openSnackbar } from "@link-loom/react-sdk";

import { connectionRequests, integrationAddress } from "../security-api-key.utils";
import { useCopy } from "@i18n/index";
import { copyText } from "@utils/clipboard.utils";

const KEY_PLACEHOLDER = "YOUR_API_KEY";
const REQUESTS = ["call"];
const CODE_SX = {
  m: 0,
  p: 1.5,
  pr: 5,
  border: 1,
  borderColor: "divider",
  borderRadius: 1,
  bgcolor: "background.default",
  color: "text.primary",
  fontSize: 12,
  whiteSpace: "pre-wrap",
  wordBreak: "break-all",
};

function CopyableCode({ text, label, onCopy }) {
  // -----------------------------------------------------
  // 7. Render
  // -----------------------------------------------------
  return (
    <Box sx={{ position: "relative" }}>
      <Box component="pre" sx={CODE_SX}>
        {text}
      </Box>
      <Tooltip title={label}>
        <IconButton size="small" aria-label={label} onClick={() => onCopy(text)} sx={{ position: "absolute", top: 6, right: 6 }}>
          <CopyIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    </Box>
  );
}

/**
 * How another system connects. With `secret`, the value of a key just created or replaced: it is shown here once, so
 * closing outside its button is ignored.
 */
function SecurityApiKeyConnectComponent({ open, secret, onClose }) {
  // -----------------------------------------------------
  // 1. Hooks
  // -----------------------------------------------------
  const copy = useCopy();
  const entityCopy = copy.security.apiKey;

  // -----------------------------------------------------
  // 4. Configs / Constants
  // -----------------------------------------------------
  const requests = connectionRequests(secret || KEY_PLACEHOLDER);
  const title = secret ? entityCopy.secret.title : entityCopy.connect.title;

  // -----------------------------------------------------
  // 5. Component Functions
  // -----------------------------------------------------
  const copyValue = async (text) => {
    if (await copyText(text)) {
      openSnackbar(entityCopy.copied, "success");
    }
  };

  // -----------------------------------------------------
  // 7. Render
  // -----------------------------------------------------
  return (
    <PopUp id="api-key-connect" isOpen={open} setIsOpen={(isOpen) => !isOpen && !secret && onClose()}>
      <Box
        role="dialog"
        aria-label={title}
        sx={{ width: "min(600px, 92vw)", display: "flex", flexDirection: "column", gap: 1.5, p: 3 }}
      >
        <Typography variant="h5" component="h2" sx={{ pr: 5 }}>
          {title}
        </Typography>
        <Typography variant="body2" sx={{ color: "text.secondary" }}>
          {secret ? entityCopy.secret.description : entityCopy.connect.description}
        </Typography>
        {secret && <CopyableCode text={secret} label={entityCopy.secret.copyKey} onCopy={copyValue} />}
        <Box>
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            {entityCopy.address}
          </Typography>
          <CopyableCode text={integrationAddress()} label={entityCopy.connect.copy} onCopy={copyValue} />
        </Box>
        {REQUESTS.map((request) => (
          <Box key={request}>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              {entityCopy.connect[request]}
            </Typography>
            <CopyableCode text={requests[request]} label={entityCopy.connect.copy} onCopy={copyValue} />
          </Box>
        ))}
        <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
          <Button variant="contained" onClick={onClose}>
            {secret ? entityCopy.secret.done : entityCopy.connect.close}
          </Button>
        </Box>
      </Box>
    </PopUp>
  );
}

export default SecurityApiKeyConnectComponent;
