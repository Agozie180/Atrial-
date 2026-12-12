import Image from "next/image";

const methods = {
  google: { label: "Continue with Google", icon: "/sign-in-google-color.png" },
  twitter: { label: "Continue with X", icon: "/sign-in-x.png" },
  solana: { label: "Sign in with a Solana wallet", icon: "/sign-in-solana.png" },
} as const;

type Provider = keyof typeof methods;

export function ProviderSignInButtons({ onChoose, disabled, walletLabel }: {
  onChoose: (provider: Provider) => void;
  disabled?: boolean;
  walletLabel?: string;
}) {
  function button(provider: Provider) {
    const { label, icon } = methods[provider];
    return <button type="button" className="button secondary" disabled={disabled} onClick={() => onChoose(provider)}>
      <Image src={icon} alt="" width={18} height={18} />{provider === "solana" && walletLabel ? walletLabel : label}
    </button>;
  }

  return <>
    <div className="sign-in-social">{button("google")}{button("twitter")}</div>
    {button("solana")}
  </>;
}
