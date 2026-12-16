"use client";

import { useEffect, useRef, type PointerEvent } from "react";
import { RUN_SPEED, type walkInput } from "@/lib/free-movement.mjs";

type Touch = { id: number; x: number; y: number; radius: number };

export function MovementJoystick({ input }: { input: ReturnType<typeof walkInput> }) {
  const touch = useRef<Touch | null>(null);

  useEffect(() => {
    // Rotation changes the center and range of the stick under a held finger.
    window.addEventListener("resize", input.releaseStick);
    return () => {
      window.removeEventListener("resize", input.releaseStick);
      input.releaseStick();
    };
  }, [input]);

  function move(event: PointerEvent<HTMLDivElement>) {
    const origin = touch.current;
    if (!origin || event.pointerId !== origin.id) return;
    const base = event.currentTarget;
    const { dx, dy, speed } = input.steer(
      (event.clientX - origin.x) / origin.radius,
      (event.clientY - origin.y) / origin.radius,
      () => {
        touch.current = null;
        delete base.dataset.active;
        delete base.dataset.running;
        base.style.removeProperty("--stick-x");
        base.style.removeProperty("--stick-y");
        base.style.removeProperty("--power");
        if (base.hasPointerCapture(origin.id)) base.releasePointerCapture(origin.id);
      },
    );
    // Move the thumb directly so pointer events never re-render the world.
    base.dataset.active = "true";
    base.dataset.running = String(speed >= RUN_SPEED * 0.8);
    base.style.setProperty("--stick-x", dx * origin.radius + "px");
    base.style.setProperty("--stick-y", dy * origin.radius + "px");
    base.style.setProperty("--power", String(speed / RUN_SPEED));
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (touch.current || event.button !== 0) return;
    event.preventDefault();
    const base = event.currentTarget;
    const { left, top, width, height } = base.getBoundingClientRect();
    // The thumb is 36% of the pad diameter. Its edge meets the outer ring at full speed.
    touch.current = { id: event.pointerId, x: left + width / 2, y: top + height / 2, radius: width * 0.32 };
    base.setPointerCapture(event.pointerId);
    move(event);
  }

  function stop(event: PointerEvent<HTMLDivElement>) {
    if (touch.current?.id === event.pointerId) input.releaseStick();
  }

  return <div className="movement-joystick" role="group"
    aria-label="Movement joystick. Drag farther to move faster. Release to stop."
    onPointerDown={start} onPointerMove={move} onPointerUp={stop}
    onPointerCancel={stop} onLostPointerCapture={stop} onContextMenu={event => event.preventDefault()}>
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="46" fill="none" stroke="#d8f7ff44" />
      <circle cx="50" cy="50" r="32" fill="none" stroke="#d8f7ff66" strokeDasharray="1 4" />
      <path d="M50 9v7 M50 84v7 M9 50h7 M84 50h7" stroke="#dcfaff" strokeWidth="2.5" strokeLinecap="round" />
      <circle className="joystick-power" cx="50" cy="50" r="46" pathLength="1" transform="rotate(-90 50 50)" />
    </svg>
    <span className="joystick-thumb" aria-hidden="true" />
  </div>;
}
