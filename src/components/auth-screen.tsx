import Image from "next/image";
import { Brand } from "./ui";

export function AuthScreen({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return <main className="auth-layout">
    <div className="auth-content">
      <Brand />
      <div className="auth-form-wrap"><h1>{title}</h1><p>{description}</p>{children}</div>
    </div>
    <div className="auth-photo" aria-hidden="true">
      <Image src="/care-morning.webp" alt="" fill sizes="(max-width: 760px) 1px, 52vw" loading="eager" />
    </div>
  </main>;
}
