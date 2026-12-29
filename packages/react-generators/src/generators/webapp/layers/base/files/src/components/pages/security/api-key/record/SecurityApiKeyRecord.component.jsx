import { useEffect, useMemo, useRef, useState } from "react";
import { Box, Button, CircularProgress, FormControlLabel, InputBase, Switch, Typography } from "@mui/material";
import { VpnKeyOutlined as KeyIcon } from "@mui/icons-material";
import { DirtyStateFooter, EntityDetailShell, OptionsField, useDirtyState } from "@link-loom/react-sdk";

import { useCopy, useLocale } from "@i18n/index";
import useCurrentUser from "@hooks/useCurrentUser.hook";
import SecurityApiKeyService from "@services/security/api-key/security-api-key.service";
import { EXPIRY_DAYS, SCOPES, createPayloadOf, dateOf, payloadOf, valuesOf } from "../security-api-key.utils";

const PERMISSIONS = ["write", "read"];
const BODY_HEIGHT = "min(180px, 30vh)";

/** One API key: the form that creates it and the one that changes its name and what it may do. */
function SecurityApiKeyRecordComponent({ record, copyLinkPath, doneLabel, onDone, onClose, onChanged, onSecret, onDirtyChange }) {
  // -----------------------------------------------------
  // 1. Hooks
  // -----------------------------------------------------
  const copy = useCopy();
  const { locale } = useLocale();
  const { organizationId } = useCurrentUser();
  const service = useMemo(() => new SecurityApiKeyService(), []);
  const entityCopy = copy.security.apiKey;
  const baseline = useMemo(() => valuesOf(record), [record]);
  const { values, setField, isDirty, status, error, save, discard } = useDirtyState(baseline, {
    onSave: async (nextValues) => {
      const problem = problemOf(nextValues);
      if (problem) {
        throw new Error(problem);
      }

      await service.edit(record.id, payloadOf(nextValues));
      await onChanged();
      return nextValues;
    },
  });

  // -----------------------------------------------------
  // 3. UI States
  // -----------------------------------------------------
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");

  // -----------------------------------------------------
  // 4. Configs / Constants
  // -----------------------------------------------------
  const isCreating = !record;
  const titleRef = useRef(null);
  const expiryOptions = Object.entries(EXPIRY_DAYS).map(([name, days]) => ({ id: days, label: entityCopy.expiry[name] }));

  // -----------------------------------------------------
  // 5. Component Functions
  // -----------------------------------------------------
  function problemOf(nextValues) {
    if (!nextValues.name.trim()) {
      return entityCopy.nameThis;
    }

    return nextValues.scopes.length ? "" : entityCopy.choosePermission;
  }

  const togglePermission = (scope, checked) => {
    setField("scopes", checked ? [...values.scopes, scope] : values.scopes.filter((chosen) => chosen !== scope));
  };

  const create = async () => {
    const problem = problemOf(values);
    if (problem) {
      setFailure(problem);
      return;
    }

    setBusy(true);
    setFailure("");
    try {
      const created = await service.add(createPayloadOf(values, { organizationId }));
      onDirtyChange?.(false);
      onSecret(created.key);
      onClose();
    } catch (creationError) {
      setFailure(creationError.message || entityCopy.actionFailed);
      setBusy(false);
    }
  };

  // -----------------------------------------------------
  // 6. Lifecycle
  // -----------------------------------------------------
  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  // A new key starts in its name.
  useEffect(() => {
    if (isCreating) {
      titleRef.current?.focus();
    }
  }, [isCreating]);

  // -----------------------------------------------------
  // 7. Render
  // -----------------------------------------------------
  const header = (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
      <KeyIcon aria-hidden sx={{ fontSize: 20, flexShrink: 0 }} />
      <InputBase
        className="stos-record-title"
        inputRef={titleRef}
        value={values.name}
        placeholder={entityCopy.nameThis}
        onChange={(event) => setField("name", event.target.value)}
        fullWidth
        inputProps={{ "aria-label": entityCopy.columns.name }}
      />
    </Box>
  );

  const meta = isCreating
    ? [
        {
          label: entityCopy.expiry.label,
          render: (
            <OptionsField
              quiet
              disableClearable
              label={entityCopy.expiry.label}
              options={expiryOptions}
              value={expiryOptions.find((option) => option.id === values.expires_in_days) || null}
              onChange={(option) => setField("expires_in_days", option.id)}
            />
          ),
        },
      ]
    : [
        { label: entityCopy.columns.value, value: record.key_hint, mono: true },
        {
          label: entityCopy.columns.lastUsed,
          value: dateOf(record.last_used_at, { locale, fallback: entityCopy.neverUsed }),
        },
        { label: entityCopy.columns.expires, value: dateOf(record.expires_at, { locale, fallback: entityCopy.never }) },
      ];

  const tabs = [
    {
      id: "permissions",
      label: entityCopy.permissionsTab,
      content: (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {PERMISSIONS.map((permission) => (
            <FormControlLabel
              key={permission}
              sx={{ alignItems: "flex-start", gap: 1, m: 0 }}
              control={
                <Switch
                  size="small"
                  checked={values.scopes.includes(SCOPES[permission])}
                  onChange={(event) => togglePermission(SCOPES[permission], event.target.checked)}
                />
              }
              label={
                <Box>
                  <Typography variant="body1">{entityCopy.permissions[permission]}</Typography>
                  <Typography variant="body2" sx={{ color: "text.secondary" }}>
                    {entityCopy.permissions[`${permission}Hint`]}
                  </Typography>
                </Box>
              }
            />
          ))}
        </Box>
      ),
    },
  ];

  return (
    <>
      <EntityDetailShell
        breadcrumbSection={entityCopy.plural}
        title={isCreating ? entityCopy.new : values.name}
        renderHeader={header}
        meta={meta}
        metaColumns={3}
        tabs={tabs}
        bodyHeight={BODY_HEIGHT}
        copyLinkPath={copyLinkPath}
        onClose={onClose}
        topBarLabels={{
          untitled: copy.common.untitled,
          copyLink: copy.common.copyLink,
          linkCopied: copy.common.linkCopied,
          close: copy.common.close,
        }}
      />
      {isCreating ? (
        <Box className="stos-dirty-footer">
          {failure && (
            <Typography variant="body2" role="alert" noWrap sx={{ color: "error.main", mr: "auto", minWidth: 0 }}>
              {failure}
            </Typography>
          )}
          <Button variant="text" onClick={onClose} disabled={busy}>
            {copy.common.cancel}
          </Button>
          <Button
            variant="contained"
            onClick={create}
            disabled={busy || !values.name.trim()}
            startIcon={busy ? <CircularProgress size={14} color="inherit" /> : undefined}
          >
            {entityCopy.create}
          </Button>
        </Box>
      ) : (
        <DirtyStateFooter
          status={status}
          error={error}
          onSave={save}
          onDiscard={discard}
          onClose={onDone}
          closeLabel={doneLabel}
          locale={locale}
        />
      )}
    </>
  );
}

export default SecurityApiKeyRecordComponent;
