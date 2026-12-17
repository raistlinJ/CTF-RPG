import { GRID_SCALES, mapGrid } from "@/lib/map-grid.mjs";

export default function GridSize({ value, onChange }: { value: number; onChange: (size: number) => void }) {
  return <label>Map size
    <select value={value} onChange={event => onChange(Number(event.target.value))}>
      {GRID_SCALES.map(gridScale => {
        const { columns, rows } = mapGrid({ gridScale });
        return <option key={gridScale} value={gridScale}>{gridScale}× · {columns} × {rows} tiles</option>;
      })}
    </select>
  </label>;
}
