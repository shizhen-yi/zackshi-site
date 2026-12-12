import Image from "next/image";

export type TravelerSealProps = {
  locale: string;
  size?: "sm" | "md";
};

/**
 * Expedition wax-seal / compass crest slot for Traveler's Notes.
 * Drop-in asset path: /images/adventure/traveler-seal.webp
 */
export function TravelerSeal({locale, size = "md"}: TravelerSealProps) {
  const px = size === "sm" ? 48 : 64;
  return (
    <span className={`adv-traveler-seal adv-traveler-seal--${size}`} data-asset-slot="traveler-seal" aria-hidden="true">
      <Image
        src="/images/adventure/traveler-seal.webp"
        alt={locale === "en" ? "Emerald Star Valley explorer seal" : "翡翠星谷旅人远征印章"}
        width={px}
        height={px}
        unoptimized
      />
    </span>
  );
}
