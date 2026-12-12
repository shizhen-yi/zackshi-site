"use client";

import {useEffect, useRef, type RefObject} from "react";
import {AdventureIcon} from "./AdventureIcons";
import "./text-parallax-hero.css";

export type TextParallaxHeroProps = {
  locale: string;
  worldHeading: string;
  worldName: string;
  tagline: string;
  errorMessage: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onReplayOpening: () => void;
  onEnterWorld: () => void;
};

/**
 * 3-plane 2.5D scroll + fine-pointer parallax hero for the Text Edition (?text=1).
 * Drop-in asset slots:
 *   - /images/adventure/starwing-valley.webp (z-scene opaque backdrop)
 *   - /images/adventure/text-hero-mid.webp   (z-mid transparent shrine arch)
 *   - /images/adventure/text-hero-near.webp  (z-near transparent foliage frame)
 */
export function TextParallaxHero({
  locale,
  worldHeading,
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
    const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const fineQuery = window.matchMedia("(pointer: fine)");
    const scroller = hero.closest<HTMLElement>(".adv-text-fallback");

    let targetPx = 0;
    let targetPy = 0;
    let curPx = 0;
    let curPy = 0;
    let curScroll = 0;
    let rafId = 0;

    const applyVars = () => {
      hero.style.setProperty("--px", curPx.toFixed(4));
      hero.style.setProperty("--py", curPy.toFixed(4));
      hero.style.setProperty("--scroll-p", curScroll.toFixed(4));
    };

    const readScrollProgress = () => {
      const top = Math.max(
        scroller ? scroller.scrollTop : 0,
        window.scrollY,
        document.documentElement.scrollTop,
      );
      const span = Math.max(1, hero.offsetHeight || 560);
      return Math.max(0, Math.min(1, top / span));
    };

    const tick = () => {
      rafId = 0;
      if (reducedQuery.matches) {
        curPx = 0;
        curPy = 0;
        curScroll = 0;
        applyVars();
        return;
      }
      const targetScroll = readScrollProgress();
      curPx += (targetPx - curPx) * 0.12;
      curPy += (targetPy - curPy) * 0.12;
      curScroll += (targetScroll - curScroll) * 0.18;
      applyVars();
      if (
        Math.abs(targetPx - curPx) > 0.002 ||
        Math.abs(targetPy - curPy) > 0.002 ||
        Math.abs(targetScroll - curScroll) > 0.002
      ) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const schedule = () => {
      if (!rafId) rafId = window.requestAnimationFrame(tick);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (reducedQuery.matches || !fineQuery.matches) return;
      const rect = hero.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1;
      targetPx = Math.max(-1, Math.min(1, nx));
      targetPy = Math.max(-1, Math.min(1, ny));
      schedule();
    };

    const onPointerLeave = () => {
      targetPx = 0;
      targetPy = 0;
      schedule();
    };

    const onScroll = () => {
      if (reducedQuery.matches) return;
      schedule();
    };

    const onMotionChange = () => {
      if (reducedQuery.matches) {
        targetPx = 0;
        targetPy = 0;
        curPx = 0;
        curPy = 0;
        curScroll = 0;
        applyVars();
      } else {
        schedule();
      }
    };

    hero.addEventListener("pointermove", onPointerMove, {passive: true});
    hero.addEventListener("pointerleave", onPointerLeave, {passive: true});
    window.addEventListener("scroll", onScroll, {passive: true});
    scroller?.addEventListener("scroll", onScroll, {passive: true});
    reducedQuery.addEventListener("change", onMotionChange);
    applyVars();

    return () => {
      hero.removeEventListener("pointermove", onPointerMove);
      hero.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("scroll", onScroll);
      scroller?.removeEventListener("scroll", onScroll);
      reducedQuery.removeEventListener("change", onMotionChange);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <header ref={heroRef} className="adv-text-hero">
      <div className="adv-text-hero__stage" aria-hidden="true">
        <div className="adv-text-hero__layer adv-text-hero__layer--far" data-asset-slot="starwing-valley">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/adventure/starwing-valley.webp" alt="" />
        </div>
        <div className="adv-text-hero__layer adv-text-hero__layer--mid" data-asset-slot="text-hero-mid">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/adventure/text-hero-mid.webp" alt="" />
        </div>
        <div className="adv-text-hero__layer adv-text-hero__layer--near" data-asset-slot="text-hero-near">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/adventure/text-hero-near.webp" alt="" />
        </div>
        <div className="adv-text-hero__scrim" />
      </div>

      <div className="adv-text-hero__copy">
        <div className="adv-title__eyebrow">
          {`${worldHeading} / ${isZh ? "文字版" : "TEXT EDITION"}`}
        </div>
        <h1 ref={headingRef} tabIndex={-1}>{worldName}</h1>
        <p className="adv-text-hero__identity">
          {isZh ? "师贞祎 · 华为 AI 产品经理" : "Zack Shi · AI Product Manager at Huawei"}
        </p>
        <p className="adv-text-hero__tagline">{tagline}</p>
        <nav className="adv-text-hero__nav" aria-label={isZh ? "快速前往" : "Jump to section"}>
          <a href="#journey">{isZh ? "经历" : "EXPERIENCE"}</a>
          <a href="#projects">{isZh ? "作品" : "WORKS"}</a>
          <a href="#contact">{isZh ? "联系" : "CONTACT"}</a>
        </nav>
        {errorMessage && <p className="adv-error" role="alert">{errorMessage}</p>}
        <div className="adv-text-hero__actions">
          <a
            className="adv-button adv-button--primary"
            href={`/${locale}?replay=1`}
            onClick={onReplayOpening}
          >
            {isZh ? "观看 3D 开场" : "WATCH THE 3D OPENING"} <AdventureIcon name="external" />
          </a>
          <button className="adv-button" type="button" onClick={onEnterWorld}>
            {errorMessage
              ? (isZh ? "进入动态 3D 世界" : "ENTER THE ANIMATED 3D WORLD")
              : (isZh ? "直接进入雨林" : "ENTER THE RAINFOREST")}{" "}
            <AdventureIcon name="external" />
          </button>
        </div>
      </div>
    </header>
  );
}
