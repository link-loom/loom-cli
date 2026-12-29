import { fireEvent, screen } from "@testing-library/react";

import en from "@i18n/en";
import { renderWithProviders } from "@tests/support/render";
import SecurityApiKeyConnectComponent from "@components/pages/security/api-key/connect/SecurityApiKeyConnect.component";

// The kit's PopUp does not render under Jest; an open one shows its children and a close control.
jest.mock("@link-loom/react-sdk", () => ({
  ...jest.requireActual("@link-loom/react-sdk"),
  PopUp: ({ isOpen, setIsOpen, children }) =>
    isOpen ? (
      <div>
        <button type="button" onClick={() => setIsOpen(false)}>
          dismiss
        </button>
        {children}
      </div>
    ) : null,
}));

const entityCopy = en.security.apiKey;

describe("SecurityApiKeyConnectComponent", () => {
  it("says how to connect with a placeholder instead of a key", () => {
    renderWithProviders(<SecurityApiKeyConnectComponent open onClose={jest.fn()} />);

    expect(screen.getByRole("dialog", { name: entityCopy.connect.title })).toHaveTextContent("api-key: YOUR_API_KEY");
  });

  it("shows a new value and closes only with its button", () => {
    const onClose = jest.fn();
    renderWithProviders(<SecurityApiKeyConnectComponent open secret="key_shown_once" onClose={onClose} />);

    expect(screen.getByRole("dialog", { name: entityCopy.secret.title })).toHaveTextContent("key_shown_once");
    fireEvent.click(screen.getByRole("button", { name: "dismiss" }));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: entityCopy.secret.done }));
    expect(onClose).toHaveBeenCalled();
  });
});
