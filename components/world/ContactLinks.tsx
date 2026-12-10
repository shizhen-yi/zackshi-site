"use client";

import {useId, useState} from "react";
import {useTranslations} from "next-intl";
import "./contact-links.css";

type CopyState = "idle" | "copied" | "failed";

function ContactIcon({kind}: {kind: "arrow" | "copy" | "check"}) {
  if (kind === "arrow") return <svg aria-hidden="true" className="contact-icon" viewBox="0 0 16 16" fill="none"><path d="M3 13 13 3M6 3h7v7" stroke="currentColor" strokeWidth="1.25" strokeLinecap="square"/></svg>;
  if (kind === "check") return <svg aria-hidden="true" className="contact-icon" viewBox="0 0 16 16" fill="none"><path d="m3 8 3 3 7-7" stroke="currentColor" strokeWidth="1.35" strokeLinecap="square" strokeLinejoin="miter"/></svg>;
  return <svg aria-hidden="true" className="contact-icon" viewBox="0 0 16 16" fill="none"><rect x="5" y="5" width="7" height="8" stroke="currentColor" strokeWidth="1.1"/><path d="M3 10V3h7" stroke="currentColor" strokeWidth="1.1"/></svg>;
}

export function ContactLinks() {
  const t = useTranslations("world");
  const feedbackId = useId();
  const [copyState, setCopyState] = useState<CopyState>("idle");

  async function copyWechat() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText("Jay_sz1");
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  const feedback = copyState === "copied" ? t("copied") : copyState === "failed" ? t("copyFailed") : "";

  return <address className="contact-links contact-links--copy">
    <a href="mailto:zackshizhenyi@gmail.com">zackshizhenyi@gmail.com</a>
    <a href="https://github.com/shizhen-yi" target="_blank" rel="noreferrer">GitHub <ContactIcon kind="arrow" /></a>
    <div className="wechat-contact">
      <span className="wechat-label">{t("wechat")}</span>
      <span className="wechat-id" tabIndex={0} aria-label={`${t("wechatId")}: Jay_sz1`}>Jay_sz1</span>
      <button className="wechat-copy" type="button" onClick={copyWechat} aria-describedby={feedbackId}>
        {copyState === "copied" ? <ContactIcon kind="check" /> : <ContactIcon kind="copy" />}
        <span>{t("copyWechat")}</span>
      </button>
      <span className={`wechat-copy-feedback is-${copyState}`} id={feedbackId} role="status" aria-live="polite">{feedback}</span>
    </div>
  </address>;
}
