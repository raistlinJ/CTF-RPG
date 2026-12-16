import React, { useEffect, useRef, useState } from "react";
import * as T from "three";
import { importedKit } from "../../lib/imported-model.mjs";
import { modelKit } from "../../lib/asset-model.mjs";
import { Orbit, RotateCcw } from "lucide-react";

export function ModelPreview({ look, media }) {
  const canvas = useRef(null),
    preview = useRef(null);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = canvas.current;
    let renderer;
    try {
      renderer = new T.WebGLRenderer({ canvas: el, alpha: true, antialias: true });
    } catch {
      queueMicrotask(() => setFailed(true));
      return;
    }
    const kit = modelKit(),
      imported = importedKit(media),
      scene = new T.Scene(),
      camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 40);
    const stage = new T.Group();
    const light = new T.DirectionalLight(0xffebda, 2.25),
      rim = new T.DirectionalLight(0xb6eaff, 2.45);
    light.position.set(3, 6, 4);
    rim.position.set(-2, 2, -3);
    scene.add(stage, new T.HemisphereLight(0xe5f4ff, 0xac9cb8, 1.9), light, rim);
    const stand = new T.Mesh(
      new T.CylinderGeometry(0.88, 0.91, 0.092, 64),
      new T.MeshStandardMaterial({ color: 0x2d3a50 }),
    );
    stand.position.y = -0.05;
    const ring = new T.Mesh(
      new T.TorusGeometry(0.79, 0.008, 8, 64),
      new T.MeshBasicMaterial({ color: 0x75efc5 }),
    );
    ring.rotation.x = Math.PI / 2;
    const shadow = new T.Mesh(
      new T.CircleGeometry(0.45, 32),
      new T.MeshBasicMaterial({ color: 0x0d1826, transparent: true, opacity: 0.63 }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.y = 0.69;
    scene.add(stand, ring, shadow);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    let frame,
      model,
      drag,
      last = 0,
      zoom = 1,
      yaw = -0.36,
      tilt = 0.21,
      person = false;
    function resize() {
      const w = el.clientWidth,
        h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      const scale = ((person ? 1.19 : 1.04) / zoom) * Math.max(1, h / w);
      camera.top = scale;
      camera.bottom = -scale;
      camera.left = (-scale * w) / h;
      camera.right = -camera.left;
      camera.updateProjectionMatrix();
    }
    function draw(now) {
      frame = requestAnimationFrame(draw);
      if (now - last < 30 || !model) return;
      last = now;
      const y = person ? 0.84 : 0.675;
      camera.position.set(0, y + 6 * Math.sin(tilt), 6 * Math.cos(tilt));
      camera.lookAt(0, y, 0);
      stage.rotation.y = yaw;
      model.pose(now / 1000);
      renderer.render(scene, camera);
    }
    function down(e) {
      drag = { x: e.clientX, y: e.clientY, yaw, tilt };
      el.setPointerCapture(e.pointerId);
    }
    function move(e) {
      if (drag) {
        yaw = drag.yaw + (e.clientX - drag.x) * 0.014;
        tilt = Math.max(0.025, Math.min(1.25, drag.tilt + (e.clientY - drag.y) * 0.012));
      }
    }
    function up() {
      drag = null;
    }
    function wheel(e) {
      e.preventDefault();
      zoom = Math.min(2, Math.max(0.65, zoom * Math.exp(-e.deltaY * 0.002)));
      resize();
    }
    const events = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up, wheel };
    for (const [type, fn] of Object.entries(events)) el.addEventListener(type, fn, { passive: false });
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    preview.current = {
      set(value) {
        model?.dispose();
        model = value.src
          ? imported.make(
              value,
              () => setError(""),
              () => setError("Unable to preview this GLB."),
            )
          : kit.make(value);
        stage.add(model.group);
        person = !!value.outfit || !!value.src;
        resize();
      },
      reset() {
        zoom = 1;
        yaw = -0.36;
        tilt = 0.21;
        resize();
      },
    };
    frame = requestAnimationFrame(draw);
    return () => {
      preview.current = null;
      cancelAnimationFrame(frame);
      observer.disconnect();
      for (const [type, fn] of Object.entries(events)) el.removeEventListener(type, fn);
      imported.dispose();
      kit.dispose();
      for (const obj of [stand, ring, shadow]) {
        obj.geometry.dispose();
        obj.material.dispose();
      }
      renderer.dispose();
      renderer.forceContextLoss();
    };
  }, [media]);
  useEffect(() => {
    preview.current?.set(look);
  }, [look, media]);
  return (
    <div className="asset-stage">
      <canvas ref={canvas} aria-label="Asset preview. Drag to rotate and scroll to zoom." />
      {error ? (
        <p role="alert">{error}</p>
      ) : failed ? (
        <p>WebGL 2 is needed for a 3D preview.</p>
      ) : (
        <>
          <span>
            <Orbit /> Drag to rotate
          </span>
          <button
            className="square"
            title="Reset preview angle"
            onClick={() => preview.current?.reset()}
          >
            <RotateCcw />
          </button>
        </>
      )}
    </div>
  );
}
