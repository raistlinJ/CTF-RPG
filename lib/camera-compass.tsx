"use client";

import React, { useImperativeHandle, useRef, useState, type Ref } from "react";
import "./camera-compass.css";

const preference = "ctf-rpg.camera-mode";
const headings = ["North", "West", "South", "East"];

export type CompassHandle = {
  auto: boolean;
  update: (turn: number, yaw: number) => void;
};

export function CameraCompass({
  ref,
  onToggle,
}: {
  ref: Ref<CompassHandle>;
  onToggle: (auto: boolean) => void;
}) {
  const dial = useRef<SVGSVGElement>(null);
  const [heading, setHeading] = useState(headings[0]);
  const [auto, setAuto] = useState(() => {
    const defaultAuto = typeof window === "undefined" || !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    try {
      const saved = localStorage.getItem(preference);
      return saved === null ? defaultAuto : saved === "auto";
    } catch {
      return defaultAuto;
    }
  });
  useImperativeHandle(
    ref,
    () => ({
      auto,
      update(turn, yaw) {
        // The pointer tracks true north continuously. The letter shows the nearest cardinal heading.
        if (dial.current) dial.current.style.transform = `rotate(${yaw}rad)`;
        setHeading(headings[((turn % 4) + 4) % 4]);
      },
    }),
    [auto],
  );

  function toggle() {
    setAuto(!auto);
    onToggle(!auto);
    try {
      localStorage.setItem(preference, auto ? "manual" : "auto");
    } catch {
      // Browsers blocking storage still allow changing the current view.
    }
  }

  return (
    <div className="camera-compass">
      <span
        className="camera-heading"
        role="img"
        aria-label={`Forward is ${heading}`}
        title={`Facing ${heading.toLowerCase()} · Mint pointer marks north`}
      >
        <svg ref={dial} viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r="14.5" stroke="#607485" fill="none" />
          <path d="M18 0 22 8 18 6.5 14 8Z" fill="#77e2c4" />
          <path d="M3 18h3m24 0h3M18 30v3" stroke="#d2deea" strokeWidth="2" />
        </svg>
        {heading[0]}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={auto}
        aria-label="Auto camera"
        title={auto ? "Auto · Drifts behind you after stopping · Switch to Manual" : "Manual camera · Switch to Auto"}
        onClick={toggle}
      >
        {auto ? "Auto" : "Manual"} <span aria-hidden="true" />
      </button>
    </div>
  );
}
