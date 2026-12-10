import type { Metadata } from "next";
import messages from "@/messages/world-lab.json";

export const metadata: Metadata = {
  title: messages.title,
  robots: { index: false, follow: false },
};

// A separate root layout keeps the lab independent of the existing locale site.
export default function WorldLabLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#030408", color: "#d8dde5" }}>
        {children}
      </body>
    </html>
  );
}
