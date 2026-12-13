import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NextIntlClientProvider, hasLocale } from "next-intl";
import { setRequestLocale } from "next-intl/server";

import { routing } from "@/i18n/routing";

import "../globals.css";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

const SITE_URL = "https://zackshi.online";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: "Zack Shi",
  authors: [{ name: "Zack Shi" }],
  creator: "Zack Shi",
  icons: { icon: "/icon.svg", apple: "/apple-icon" },
};

export default async function LocaleLayout(props: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await props.params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const personJsonLd = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: "Zack Shi",
    url: SITE_URL,
    email: "mailto:zackshizhenyi@gmail.com",
    jobTitle: locale === "zh" ? "AI 产品经理" : "AI Product Manager",
    description:
      locale === "zh"
        ? "负责企业级 Agent、共享 RAG 底座、合规治理与跨组织交付。"
        : "Enterprise Agents, shared RAG foundations, compliance, and cross-organization delivery.",
  };

  return (
    <html lang={locale} className="atlas-fonts" style={{"--font-ui": "IBM Plex Sans", "--font-display": "Noto Serif SC"} as React.CSSProperties}>
      <body>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(personJsonLd) }}
        />
        <NextIntlClientProvider>
          <main id="main">{props.children}</main>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
