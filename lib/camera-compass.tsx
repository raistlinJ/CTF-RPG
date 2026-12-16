"use client";

import React, { useImperativeHandle, useRef, useState, type Ref } from "react";
import "./camera-compass.css";

const preference = "ctf-rpg.snap-camera";
const headings = ["North", "West", "South", "East"];

export type CompassHandle = {
  enabled: boolean;
  update: (turn: number, yaw: number) => void;
};

export function CameraCompass({
  ref,
  onToggle,
}: {
  ref: Ref<CompassHandle>;
  onToggle: (enabled: boolean) => void;
}) {
  const dial = useRef<SVGSVGElement>(null);
  const [heading, setHeading] = useState(headings[0]);
  const [enabled, setEnabled] = useState(() => {
    try {
      return localStorage.getItem(preference) !== "off";
    } catch {
      return true;
    }
  });
  useImperativeHandle(
    ref,
    () => ({
      enabled,
      update(turn, yaw) {
        // The pointer tracks true north continuously. The letter shows where W goes.
        if (dial.current) dial.current.style.transform = `rotate(${yaw}rad)`;
        setHeading(headings[((turn % 4) + 4) % 4]);
      },
    }),
    [enabled],
  );

  function toggle() {
    setEnabled(!enabled);
    onToggle(!enabled);
    try {
      localStorage.setItem(preference, enabled ? "off" : "on");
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
        title={`W moves ${heading.toLowerCase()} · Mint pointer marks north`}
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
        aria-checked={enabled}
        aria-label="Snap camera to grid"
        title="Snap camera to grid after dragging"
        onClick={toggle}
      >
        Snap <span aria-hidden="true" />
      </button>
    </div>
  );
}
