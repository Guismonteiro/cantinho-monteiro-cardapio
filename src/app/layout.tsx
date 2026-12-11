import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://cantinho-monteiro-cardapio.vercel.app"),
  title: "Cantinho Monteiro — Cardápio",
  description: "Cantinho Monteiro — cozinha afetiva. Sabor caseiro, com muito amor! Veja o cardápio e faça sua encomenda.",
  openGraph: {
    title: "Cantinho Monteiro — Cardápio",
    description: "Sabor caseiro, com muito amor! Bolos, doces, lasanha, feijoada e à la carte sob encomenda.",
    images: ["/assets/logo.jpg"],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
