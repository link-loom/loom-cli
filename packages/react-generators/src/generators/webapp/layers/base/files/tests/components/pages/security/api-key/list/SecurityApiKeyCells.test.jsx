import { screen } from "@testing-library/react";

import en from "@i18n/en";
import { renderWithProviders } from "@tests/support/render";
import { RECORD, STATUSES } from "@tests/security/api-key/security-api-key.fixtures";
import { ApiKeyName, ApiKeyPermissions } from "@components/pages/security/api-key/list/SecurityApiKeyCells.component";

const entityCopy = en.security.apiKey;

describe("API key cells", () => {
  it("offers no status change on a deleted key, and says when one expired", () => {
    renderWithProviders(<ApiKeyName entity={{ ...RECORD, status: STATUSES.deleted, expires_at: 1 }} statuses={STATUSES} />);

    expect(screen.getByLabelText(STATUSES.deleted.title)).not.toHaveAttribute("type", "button");
    expect(screen.getByText(entityCopy.expired)).toBeInTheDocument();
  });

  it("names the permissions a key has", () => {
    renderWithProviders(<ApiKeyPermissions scopes={RECORD.scopes} />);

    expect(screen.getByText(`${entityCopy.permissions.writeCode}, ${entityCopy.permissions.readCode}`)).toBeInTheDocument();
  });
});
