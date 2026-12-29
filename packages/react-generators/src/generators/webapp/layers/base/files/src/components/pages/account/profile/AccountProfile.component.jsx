import { VeripassUserManager } from "@veripass/react-sdk";

import useCurrentUser from "@hooks/useCurrentUser.hook";

/** The person's own Veripass record. */
export default function AccountProfileComponent() {
  const { identity } = useCurrentUser();

  return (
    <section className="container-fluid my-4 px-4">
      <section className="row">
        <article className="col-12 mx-auto">
          <VeripassUserManager
            userId={identity}
            apiKey={import.meta.env.VITE_APP_VERIPASS_API_KEY}
            environment={import.meta.env.VITE_APP_BLACKWOOD_APPS_ENVIRONMENT}
          />
        </article>
      </section>
    </section>
  );
}
