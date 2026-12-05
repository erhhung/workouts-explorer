import type { ReactNode } from "react";
import { Mark } from "../components/Mark";

export function PublicFrame({
  eyebrow,
  title,
  intro,
  children,
  className,
}: {
  eyebrow: string;
  title: string;
  intro: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <main className={`public-layout${className ? ` ${className}` : ""}`}>
      <section className="public-story" aria-label="Workouts Explorer">
        <div className="contours" aria-hidden="true" />
        <div className="public-brand">
          <Mark />{" "}
          <span>
            Workouts
            <br />
            Explorer
          </span>
        </div>
        <div className="story-copy">
          <p className="kicker">A lifetime, in motion</p>
          <p>
            Trace every familiar road, hard-earned summit, and route still waiting beyond the next
            turn.
          </p>
        </div>
      </section>
      <section className="auth-panel">
        <div className="mobile-brand">
          <Mark compact />
          <strong>Workouts Explorer</strong>
        </div>
        <div className="auth-card">
          <p className="eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          {intro && <p className="lede">{intro}</p>}
          {children}
        </div>
        <p className="auth-foot">Private by design. Your routes remain yours.</p>
      </section>
    </main>
  );
}
