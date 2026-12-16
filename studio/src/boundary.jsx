import React, { useState, useEffect, useRef } from "react";
import { Moon, PanelsTopLeft, Sun, Sunset, Upload, X, Mountain } from "lucide-react";
import { boundaries, boundaryFor } from "../../lib/studio-scene.mjs";
import { IMAGE_FILE_LIMIT } from "../../lib/pack-limits.mjs";
import { digest } from "./project.mjs";
import "./boundary.css";

const icons = { indoor: PanelsTopLeft, day: Sun, sunset: Sunset, night: Moon };

async function readSky(file) {
  if (file.size > IMAGE_FILE_LIMIT) throw Error("Choose an image up to 8 MB.");
  const data = new Uint8Array(await file.arrayBuffer());
  const starts = (...values) => values.every((v, i) => data[i] === v);
  const ext = starts(137, 80, 78, 71, 13, 10, 26, 10)
    ? "png"
    : starts(255, 216, 255)
      ? "jpg"
      : starts(82, 73, 70, 70) && String.fromCharCode(...data.subarray(8, 12)) === "WEBP"
        ? "webp"
        : null;
  if (!ext) throw Error("Choose a PNG, JPEG or WebP image.");
  const image = await createImageBitmap(file).catch(() => {
    throw Error("This image could not be opened.");
  });
  const { width, height } = image;
  image.close();
  if (width > 8192 || height > 4096) throw Error("Use a panorama up to 8192 × 4096 pixels.");
  return { path: "/api/assets/" + (await digest(data)) + "." + ext, data };
}

export function WorldBoundary({ scene, room, patch, upload, media }) {
  const value = boundaryFor(scene, room);
  const data = media[scene.panorama];
  const thumbnail = useRef(null);
  useEffect(() => {
    if (!data) return;
    const url = URL.createObjectURL(new Blob([data]));
    thumbnail.current.style.backgroundImage = `url("${url}")`;
    return () => URL.revokeObjectURL(url);
  }, [data]);
  return (
    <section className="world-boundary">
      <h3>
        <Mountain />
        World boundary
      </h3>
      <div className="boundary-options">
        {Object.entries(boundaries).map(([id, title]) => {
          const Icon = icons[id];
          return (
            <button key={id} aria-pressed={value === id} onClick={() => patch({ boundary: id })}>
              <span className={"bound-" + id}>
                <Icon />
              </span>
              {title}
            </button>
          );
        })}
      </div>
      <p>
        {value === "indoor"
          ? "Walk through to see the ceiling and overhead lights."
          : data
            ? "Your panorama replaces the outdoor sky. The preset controls lighting."
            : "Walk through to see the sky and park beyond the fence."}
      </p>
      {data && (
        <div className="panorama-row">
          <span ref={thumbnail} className="sky-thumbnail" role="img" aria-label="Panorama" />
          <small>{value === "indoor" ? "Saved for outdoors" : "Custom sky"}</small>
          <button
            className="square"
            aria-label="Remove panorama"
            title="Remove panorama"
            onClick={() => patch({ panorama: undefined })}
          >
            <X />
          </button>
        </div>
      )}
      {value !== "indoor" && (
        <button className="wide" onClick={upload}>
          <Upload />
          {data ? "Replace panorama" : "Upload panorama"}
        </button>
      )}
    </section>
  );
}

export function SkyUpload({ save, close }) {
  const [error, setError] = useState(""),
    [reading, setReading] = useState(false);
  const [file, setFile] = useState(null);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  return (
    <>
      <p>
        Use a 360° panorama for a seamless sky. A 2:1 landscape image works best. The image travels with
        the 3D game ZIP.
      </p>
      <label className="drop">
        <Upload />
        {file?.name || "Choose a JPEG, PNG or WebP up to 8 MB"}
        <input
          type="file"
          disabled={reading}
          aria-label="Panorama image"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => {
            setFile(e.target.files[0]);
            setError("");
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="row">
        <button onClick={close}>Cancel</button>
        <button
          className="primary"
          disabled={!file || reading}
          onClick={async () => {
            setReading(true);
            try {
              const sky = await readSky(file);
              if (active.current) save(sky);
            } catch (e) {
              setError(e.message);
              setReading(false);
            }
          }}
        >
          {reading ? "Reading image…" : "Use panorama"}
        </button>
      </div>
    </>
  );
}
