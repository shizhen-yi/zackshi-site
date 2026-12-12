"use client";

import {useEffect, useState} from "react";
import {useTranslations} from "next-intl";
import "./contact-links.css";

const contacts = {email: "zackshizhenyi@gmail.com", wechat: "Jay_sz1"};
type Channel = keyof typeof contacts;

function ContactIcon({kind}: {kind: "arrow" | "copy" | "check"}) {
  if (kind === "arrow") return <svg aria-hidden="true" className="contact-icon" viewBox="0 0 16 16" fill="none"><path d="M3 13 13 3M6 3h7v7" stroke="currentColor" strokeWidth="1.25" strokeLinecap="square"/></svg>;
  if (kind === "check") return <svg aria-hidden="true" className="contact-icon" viewBox="0 0 16 16" fill="none"><path d="m3 8 3 3 7-7" stroke="currentColor" strokeWidth="1.35" strokeLinecap="square" strokeLinejoin="miter"/></svg>;
  return <svg aria-hidden="true" className="contact-icon" viewBox="0 0 16 16" fill="none"><rect x="5" y="5" width="7" height="8" stroke="currentColor" strokeWidth="1.1"/><path d="M3 10V3h7" stroke="currentColor" strokeWidth="1.1"/></svg>;
}

export function ContactLinks() {
  const t = useTranslations("world");
  const [result, setResult] = useState<{channel: Channel; shortcut?: string}>();
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(undefined), 2600);
    return () => clearTimeout(timer);
  }, [result]);

  async function copy(channel: Channel, button: HTMLButtonElement) {
    try {
      await navigator.clipboard.writeText(contacts[channel]);
      setResult({channel});
    } catch {
      // Leave the actual address selected so the native copy shortcut works.
      const value = button.previousElementSibling;
      if (!value?.isConnected || !button.getClientRects().length) return;
      window.getSelection()?.selectAllChildren(value);
      setResult({channel, shortcut: /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘C" : "Ctrl+C"});
    }
  }

  function action(channel: Channel) {
    const label = t(channel === "email" ? "copyEmail" : "copyWechat");
    const active = result?.channel === channel;
    return <button type="button" aria-label={label} title={label} className="contact-copy"
      data-active={active || undefined} onClick={event => copy(channel, event.currentTarget)}>
      {active && result.shortcut ? <kbd>{result.shortcut}</kbd> : <ContactIcon kind={active ? "check" : "copy"}/>}
    </button>;
  }

  return <address className="contact-links">
    <span className="wechat-contact">
      <span className="wechat-label">{t("wechat")}</span>
      <span className="wechat-id">{contacts.wechat}</span>
      {action("wechat")}
    </span>
    <span className="email-contact">
      <a href={`mailto:${contacts.email}`}>{contacts.email}</a>
      {action("email")}
    </span>
    <a href="https://github.com/shizhen-yi" target="_blank" rel="noreferrer">GitHub <ContactIcon kind="arrow"/></a>
    <span className="sr-only" role="status">{result && (result.shortcut ? t("copyFailed", {shortcut:result.shortcut}) : t("copied"))}</span>
  </address>;
}
