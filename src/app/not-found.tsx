import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Brand } from "@/components/ui";

export default function NotFound() {
  return <main className="public-center">
    <Brand />
    <h1>Page unavailable</h1>
    <p>The page may have moved or your access may have changed.</p>
    <Link className="button primary" href="/"><ArrowLeft size={17} /> Atrial home</Link>
  </main>;
}
