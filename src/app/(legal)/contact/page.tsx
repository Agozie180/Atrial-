import type { Metadata } from "next";
import { email } from "@/lib/validation";

export const metadata: Metadata = { title: "Contact" };

export default function Contact() {
  const inbox = email.safeParse(process.env.ATRIAL_SUPPORT_EMAIL);
  return <>
    <h1>Contact</h1>
    <p>For help with Atrial or questions about your data, contact the project maintainer.</p>
    <p><a className="text-link" href="https://x.com/chiagozie50" rel="noreferrer">Contact on X</a></p>
    {inbox.success && <p><a className="text-link" href={"mailto:" + inbox.data}>{inbox.data}</a></p>}
    <p>Keep health records, wallet recovery information and verification codes out of support messages and public issues.</p>
  </>;
}
