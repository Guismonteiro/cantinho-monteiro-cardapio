import PublicMenu from "@/components/PublicMenu";
import { getCatalog } from "@/lib/repository";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const catalog = await getCatalog();
  return <PublicMenu catalog={catalog} />;
}
