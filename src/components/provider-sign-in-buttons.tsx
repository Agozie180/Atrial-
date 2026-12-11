import Image from "next/image";

const methods = {
  google: { label: "Continue with Google", icon: "/sign-in-google.png" },
  twitter: { label: "Continue with X", icon: "/sign-in-x.png" },
  solana: { label: "Sign in with a Solana wallet", icon: "/sign-in-solana.svg" },
} as const;

type Provider = keyof typeof methods;

export function ProviderSignInButtons({ onChoose, disabled, describedBy }: {
  onChoose?: (provider: Provider) => void;
  disabled?: boolean;
  describedBy?: string;
}) {
  function button(provider: Provider) {
    const { label, icon } = methods[provider];
    return <button type="button" className="button secondary" disabled={disabled || !onChoose} aria-describedby={describedBy}
      onClick={onChoose ? () => onChoose(provider) : undefined}>
      <Image src={icon} alt="" width={18} height={18} />{label}
    </button>;
  }

  return <>
    <div className="sign-in-social">{button("google")}{button("twitter")}</div>
    {button("solana")}
  </>;
}
