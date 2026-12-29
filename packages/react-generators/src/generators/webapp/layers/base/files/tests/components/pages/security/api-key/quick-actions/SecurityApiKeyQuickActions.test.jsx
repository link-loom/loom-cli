import { fireEvent, screen, waitFor } from "@testing-library/react";

import en from "@i18n/en";
import { renderWithProviders } from "@tests/support/render";
import { RECORD, serviceMock } from "@tests/security/api-key/security-api-key.fixtures";
import SecurityApiKeyQuickActionsComponent from "@components/pages/security/api-key/quick-actions/SecurityApiKeyQuickActions.component";

const mockService = serviceMock();
jest.mock("@services/security/api-key/security-api-key.service", () => jest.fn(() => mockService));

const entityCopy = en.security.apiKey;

describe("SecurityApiKeyQuickActionsComponent", () => {
  beforeEach(() => jest.clearAllMocks());

  it("rotates after asking and hands the new value over", async () => {
    mockService.rotate.mockResolvedValue({ key: "key_new" });
    const onDone = jest.fn();
    renderWithProviders(
      <SecurityApiKeyQuickActionsComponent pending={{ action: "rotate", entity: RECORD }} onClose={jest.fn()} onDone={onDone} />
    );

    fireEvent.click(screen.getByRole("button", { name: entityCopy.rotateConfirm.action }));

    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ key: "key_new" }));
    expect(mockService.rotate).toHaveBeenCalledWith(RECORD.id);
  });

  it("stays open with the backend's message when it fails", async () => {
    mockService.revoke.mockRejectedValue(new Error("Not allowed"));
    const onClose = jest.fn();
    renderWithProviders(
      <SecurityApiKeyQuickActionsComponent pending={{ action: "revoke", entity: RECORD }} onClose={onClose} onDone={jest.fn()} />
    );

    fireEvent.click(screen.getByRole("button", { name: entityCopy.revokeConfirm.action }));

    expect(await screen.findByText("Not allowed")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
