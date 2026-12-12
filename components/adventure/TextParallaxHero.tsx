"use client";

import {useEffect, useRef, type RefObject} from "react";
import Image from "next/image";
import {AdventureIcon, StarwingMark} from "./AdventureIcons";
import "./text-parallax-hero.css";

export type TextParallaxHeroProps = {
  locale: string;
  worldName: string;
  tagline: string;
  errorMessage: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onReplayOpening: () => void;
  onEnterWorld: () => void;
};

export function TextParallaxHero({
  locale,
  worldName,
  tagline,
  errorMessage,
  headingRef,
  onReplayOpening,
  onEnterWorld,
}: TextParallaxHeroProps) {
  const heroRef = useRef<HTMLElement>(null);
  const isZh = locale !== "en";

  useEffect(() => {
    const hero = heroRef.current;
    if (!hero) return;
    const motion = matchMedia("(prefers-reduced-motion: no-preference)");
    const onScroll = () => {
      if (motion.matches) hero.style.setProperty("--drift", Math.min(42, window.scrollY * .07) + "px");
    };
    onScroll();
    window.addEventListener("scroll", onScroll, {passive:true});
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return <>
    <header id="valley" ref={heroRef} className="adv-text-hero"
      onPointerMove={event => {
        if (event.pointerType !== "mouse") return;
        const hero=event.currentTarget;
        const {left,top,width,height}=hero.getBoundingClientRect();
        const x=(.5-(event.clientX-left)/width)*24, y=(.5-(event.clientY-top)/height)*14;
        hero.style.setProperty("--look", `${x}px, ${y}px`);
      }}
      onPointerLeave={event => event.currentTarget.style.removeProperty("--look")}>
      <Image className="adv-text-hero__scene" src="/images/adventure/starwing-valley.webp"
        alt="" fill unoptimized loading="eager" />
      <div className="adv-text-hero__copy">
        <div className="adv-title__eyebrow">{isZh ? "文字版" : "TEXT EDITION"}</div>
        <h1 ref={headingRef} tabIndex={-1}>{worldName}</h1>
        <p className="adv-text-hero__identity">
          {isZh ? "师贞祎 · 华为 AI 产品经理" : "Zack Shi · AI Product Manager at Huawei"}
        </p>
        <p className="adv-text-hero__tagline">{tagline}</p>
        {errorMessage && <p className="adv-error" role="alert">{errorMessage}</p>}
        <div className="adv-text-hero__actions">
          <a
            className="adv-button adv-button--primary"
            href={`/${locale}?replay=1`}
            onClick={onReplayOpening}
          >
            {isZh ? "观看 3D 开场" : "WATCH THE 3D OPENING"} <AdventureIcon name="external" />
          </a>
          {errorMessage
            ? <button className="adv-button" type="button" onClick={onEnterWorld}>
              {isZh ? "进入动态 3D 世界" : "ENTER THE ANIMATED 3D WORLD"} <AdventureIcon name="external" />
            </button>
            : <a className="adv-button" href={`/${locale}?explore=1`}>
              {isZh ? "直接进入雨林" : "ENTER THE RAINFOREST"} <AdventureIcon name="external" />
            </a>}
        </div>
      </div>
    </header>
    <nav className="adv-text-hero__nav" aria-label={isZh ? "快速前往" : "Jump to section"}>
      <a href="#journey">{isZh ? "经历" : "EXPERIENCE"}</a>
      <a href="#projects">{isZh ? "作品" : "WORKS"}</a>
      <a href="#contact">{isZh ? "联系" : "CONTACT"}</a>
      <a href={isZh ? "/en?text=1" : "/zh?text=1"} lang={isZh ? "en" : "zh"}
        onClick={event=>{event.currentTarget.hash=location.hash;}}>{isZh ? "English" : "中文"}</a>
      <a href="#valley"><StarwingMark/>{isZh ? "返回页首" : "BACK TO TOP"} ↑</a>
    </nav>
  </>;
}
