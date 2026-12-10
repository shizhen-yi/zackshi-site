import { notFound } from "next/navigation";
import WorldLab from "./world-lab";

export default async function WorldLabPage({ searchParams }: {
  searchParams: Promise<{ debug?: string | string[] }>;
}) {
  // NEXT_PUBLIC_* is baked in at build time. Production previews must explicitly
  // opt in when building; the normal production build serves an actual 404.
  if (process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_WORLD_LAB !== "1") {
    notFound();
  }
  const { debug } = await searchParams;
  return <WorldLab particles={debug === "particles"} />;
}
