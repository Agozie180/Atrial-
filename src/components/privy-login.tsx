"use client";

import { useContext, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useLogin, useLoginWithEmail, useLoginWithOAuth, useLoginWithSiws, useModalStatus, useOAuthTokens, usePrivy } from "@privy-io/react-auth";
import { ArrowLeft, CheckCircle2, ExternalLink, LoaderCircle, Mail } from "lucide-react";
import { StandardConnect, type StandardConnectFeature } from "@wallet-standard/features";
import type { Wallet as StandardWallet, WalletAccount } from "@wallet-standard/base";
import { base64 } from "@scure/base";
import { authLink } from "@/lib/auth-paths";
import { mainnetChain } from "@/lib/portfolio";
import { exchangePrivyAccount } from "@/lib/privy/client";
import { email as emailSchema } from "@/lib/validation";
import { walletBrowseLinks } from "@/lib/wallet-links";
import { solanaAccounts, useStandardWallets } from "@/lib/wallet-standard";
import { GetStartedContext, GetStartedDialog } from "./get-started";
import { ProviderSignInButtons } from "./provider-sign-in-buttons";

type Props = { intent: "sign-in"; next: string; linkedId?: string; oauthReturn?: boolean } | { intent: "link" };

function focusInput(input: HTMLInputElement | null) {
  input?.focus();
}

export function PrivyGetStarted({ next, oauthReturn, children }: { next: string; oauthReturn: boolean; children: ReactNode }) {
  const { isOpen } = useModalStatus();
  return <GetStartedDialog suspended={isOpen} initialOpen={oauthReturn}
    content={<PrivyLogin intent="sign-in" next={next} oauthReturn={oauthReturn} />}>
    {children}
  </GetStartedDialog>;
}

export function PrivyLogin(props: Props) {
  const { ready, authenticated, user, logout } = usePrivy();
  const openGetStarted = useContext(GetStartedContext);
  const busy = useRef(false);
  const googleGrant = useRef<{ userId: string; accessToken: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [connection, setConnection] = useState<"returning" | "connecting" | "connected" | null>(
    props.intent === "sign-in" && props.oauthReturn ? "returning" : null);
  const [method, setMethod] = useState<"email" | "wallet" | null>(null);
  const [email, setEmail] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [walletOrigin, setWalletOrigin] = useState("");
  const expectedId = props.intent === "sign-in" ? props.linkedId : undefined;
  const wrongAccount = !!(expectedId && authenticated && user?.id !== expectedId);

  useOAuthTokens({ onOAuthTokenGrant: ({ user, oAuthTokens }) => {
    if (props.intent === "sign-in" && oAuthTokens.provider === "google") {
      googleGrant.current = { userId: user.id, accessToken: oAuthTokens.accessToken };
    }
  } });

  async function exchange(id: string) {
    if (busy.current) return;
    if (expectedId && id !== expectedId) {
      setError("Choose the Privy account you linked to Atrial.");
      return;
    }
    busy.current = true;
    setPending(true);
    setError("");
    if (openGetStarted) {
      setConnection("connecting");
      openGetStarted();
    }
    try {
      // Privy emits the OAuth token grant immediately after the login event.
      await Promise.resolve();
      const googleAccessToken = googleGrant.current?.userId === id ? googleGrant.current.accessToken : undefined;
      googleGrant.current = null;
      await exchangePrivyAccount(props.intent, googleAccessToken);
      if (props.intent === "link") window.location.reload();
      else {
        if (openGetStarted) {
          setConnection("connected");
          await new Promise<void>((resolve) => window.setTimeout(resolve, 700));
        }
        window.location.assign(props.next);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t finish signing in. Try again.");
      setConnection(null);
      openGetStarted?.();
      busy.current = false;
      setPending(false);
    }
  }

  const onComplete = ({ user }: { user: { id: string } }) => void exchange(user.id);
  function onLoginError(code: string) {
    if (busy.current || (code === "exited_auth_flow" && connection !== "returning")) return;
    setConnection(null);
    if (code === "disallowed_login_method") setError("This sign-in method is unavailable. Choose another method.");
    else if (code === "exited_auth_flow") setError("Sign-in was cancelled. Choose a method to try again.");
    else setError("Couldn’t complete sign-in. Try again.");
    openGetStarted?.();
  }
  const { login } = useLogin({ onComplete, onError: onLoginError });
  const { initOAuth, loading: oauthLoading, state: oauthState } = useLoginWithOAuth({ onComplete, onError: onLoginError });
  const emailLogin = useLoginWithEmail({ onComplete });
  const siws = useLoginWithSiws();
  const wallets = useStandardWallets().filter((wallet) => wallet.chains.includes(mainnetChain) &&
    wallet.features[StandardConnect] && wallet.features["solana:signMessage"]);

  async function emailSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError("");
    const address = emailSchema.safeParse(email);
    if (!address.success) { setError("Enter a valid email address."); return; }
    const code = new FormData(event.currentTarget).get("code");
    setPending(true);
    try {
      if (codeSent && typeof code === "string") await emailLogin.loginWithCode({ code });
      else { await emailLogin.sendCode({ email: address.data }); setCodeSent(true); }
    } catch {
      setError(codeSent ? "Couldn’t verify that code. Check it or request another." : "Couldn’t send a code. Check the address and try again.");
    } finally {
      if (!busy.current) setPending(false);
    }
  }

  async function connect(wallet: StandardWallet) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const connector = wallet.features[StandardConnect] as StandardConnectFeature[typeof StandardConnect];
      const { accounts } = await connector.connect();
      const account = solanaAccounts(accounts)[0];
      if (!account) { setError("Unlock your wallet and select a Solana mainnet account."); return; }
      const message = await siws.generateSiwsMessage({ address: account.address, chain: mainnetChain });
      const signer = wallet.features["solana:signMessage"] as {
        signMessage: (input: { account: WalletAccount; message: Uint8Array }) => Promise<readonly { signature: Uint8Array }[]>;
      };
      const [signed] = await signer.signMessage({ account, message: new TextEncoder().encode(message) });
      if (!signed || signed.signature.length !== 64) throw new Error();
      const accountUser = await siws.loginWithSiws({ message, signature: base64.encode(signed.signature), connectorType: "injected" });
      await exchange(accountUser.id);
    } catch {
      setError("Wallet sign-in was declined or could not finish. Unlock your wallet and try again, or use email.");
    } finally {
      if (!busy.current) setPending(false);
    }
  }

  async function endPrivySession() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      await logout();
    } catch {
      setError("Couldn’t close the Privy session. Try again.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function begin(wallet = false) {
    setError("");
    if (wrongAccount) {
      await endPrivySession();
      return;
    }
    if (authenticated && user) await exchange(user.id);
    else if (wallet && openGetStarted) login({ loginMethods: ["wallet"] });
    else if (wallet) { setWalletOrigin(window.location.origin); setMethod("wallet"); }
    else setMethod("email");
  }

  async function social(provider: "google" | "twitter") {
    setError("");
    setConnection(null);
    try { await initOAuth({ provider }); }
    catch (failure) { onLoginError((failure as { privyErrorCode?: string })?.privyErrorCode ?? "oauth_error"); }
  }

  const label = wrongAccount ? "Sign out of this Privy account" : props.intent === "link" ? "Link Privy sign-in" :
    expectedId ? "Sign in to your Privy wallet" : authenticated ? "Continue with Privy" : "Continue with email";
  const contact = user?.email?.address ?? user?.google?.email ?? user?.apple?.email;
  const disabled = !ready || pending || oauthLoading;
  const callbackFailed = connection === "returning" && oauthState.status === "error";
  const message = error || (callbackFailed ? "Couldn’t complete sign-in. Choose a method to try again." : "");

  if (connection && !callbackFailed) {
    const connected = connection === "connected";
    return <div className="sign-in-progress" role="status">
      {connected ? <CheckCircle2 className="sign-in-check" size={24} aria-hidden="true" /> :
        <LoaderCircle className="spin" size={24} aria-hidden="true" />}
      <div><strong>{connected ? "Connected" : "Connecting to Atrial…"}</strong>
        <p className="small muted">{connected ? "Opening your workspace…" : "Finishing your sign-in."}</p></div>
    </div>;
  }

  return <div className="privy-login">
    {!ready && openGetStarted && <p className="small muted" role="status">Connecting to Privy…</p>}
    {(!method || authenticated) && <div className="sign-in-methods">
      <button type="button" className={openGetStarted && !authenticated ? "button secondary" : "button primary"} disabled={disabled} onClick={() => begin()}>
        {pending ? <><LoaderCircle className="spin" size={17} aria-hidden="true" /> Connecting…</> : <>
          {!authenticated && <Mail size={18} aria-hidden="true" />}{label}
        </>}
      </button>
      {props.intent === "sign-in" && !authenticated && <ProviderSignInButtons disabled={disabled} walletLabel={openGetStarted ? "Connect with wallet" : undefined} onChoose={(provider) => {
        if (provider === "solana") void begin(true);
        else void social(provider);
      }} />}
    </div>}
    {method === "email" && !authenticated && <form className="stack-form" onSubmit={emailSubmit} noValidate>
      <label className="field"><span>Email address</span><input ref={openGetStarted && !codeSent ? focusInput : undefined}
        type="email" autoComplete="email" required maxLength={254}
        value={email} onChange={(event) => setEmail(event.target.value)} readOnly={codeSent} /></label>
      {codeSent && <label className="field"><span>Verification code</span><input ref={openGetStarted ? focusInput : undefined}
        name="code" autoComplete="one-time-code" inputMode="numeric" required pattern="[0-9]{6}" maxLength={6} /></label>}
      <div className="wallet-controls"><button type="submit" className="button primary" disabled={pending}>{pending ? "Checking…" : codeSent ? "Verify code" : "Send sign-in code"}</button>
        {codeSent && <button type="button" className="button secondary" disabled={pending} onClick={() => { setCodeSent(false); setError(""); }}>Request another code</button>}
      </div>
    </form>}
    {props.intent === "sign-in" && !authenticated && method === "wallet" && <div className="section-stack">
      <p className="small muted">Sign a message to prove wallet ownership.</p>
      {wallets.length ? <div className="wallet-controls">{wallets.map((wallet) => <button className="button secondary small-button" key={wallet.name}
        disabled={pending} type="button" onClick={() => connect(wallet)}>Connect {wallet.name}</button>)}</div> :
        <p className="small muted">No compatible wallet detected. On desktop, install or unlock a wallet and reload. On a phone, open Atrial inside your wallet.</p>}
      <div className="wallet-controls">{walletBrowseLinks(walletOrigin, authLink("/sign-in", props.next)).map(({ href, name }) =>
        <a key={name} href={href} className="button secondary small-button" target="_blank" rel="noreferrer">Open in {name} <ExternalLink size={14} /></a>)}</div>
      <button type="button" className="text-button" disabled={pending}
        onClick={() => { setError(""); login({ loginMethods: ["wallet"], walletChainType: "solana-only" }); }}>More wallet options including WalletConnect</button>
    </div>}
    {!authenticated && method && <button type="button" className="text-button sign-in-back" disabled={pending} onClick={() => {
      setMethod(null);
      setCodeSent(false);
      setError("");
    }}><ArrowLeft size={15} aria-hidden="true" /> Back to sign-in options</button>}
    {authenticated && !wrongAccount && <div className="privy-session">
      {contact && <span className="small muted wrap-content">{contact}</span>}
      <button type="button" className="text-button" onClick={endPrivySession} disabled={pending}>Use a different Privy account</button>
    </div>}
    {message && <p role="alert" className="form-message error-message">{message}</p>}
  </div>;
}
