import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NextIntlClientProvider, hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { routing } from "@/i18n/routing";

import "../globals.css";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

const SITE_URL = "https://zackshi.online";

export async function generateMetadata(props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await props.params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "meta" });
  const title = t("title");
  const description = t("description");
  const socialImage = `/images/og-image-${locale}.jpg?v=emerald-star-valley`;
  const socialImageAlt = t("socialImageAlt");

  return {
    metadataBase: new URL(SITE_URL),
    title,
    description,
    applicationName: "Zack Shi",
    authors: [{ name: "Zack Shi" }],
    creator: "Zack Shi",
    alternates: {
      canonical: `/${locale}`,
      languages: {
        "zh-CN": "/zh",
        "en-US": "/en",
      },
    },
    openGraph: {
      type: "website",
      url: `${SITE_URL}/${locale}`,
      siteName: "Zack Shi",
      title,
      description,
      locale: locale === "zh" ? "zh_CN" : "en_US",
      images: [
        {
          url: socialImage,
          width: 1200,
          height: 630,
          alt: socialImageAlt,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [socialImage],
    },
    icons: {
      icon: "/icon.svg",
      apple: "/apple-icon",
    },
  };
}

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
