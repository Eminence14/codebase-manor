import { useEffect, useMemo, useRef } from "react";
import { Html } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { PALETTE } from "./lighting";
import { useFirstPerson } from "./selection";
import type { RoomView } from "./roomViews";

const FONT = "Inter, system-ui, sans-serif";

/**
 * The nameplate of one Room_Box or the Hall_Box, on its top front edge and
 * hidden in the First_Person_View. The room's walls, floor and dust are
 * drawn for all rooms at once by Surfaces and RoomDressing.
 */
export function Room({ view }: { view: RoomView }) {
  const { box, room, label, problem } = view;
  const firstPerson = useFirstPerson();
  if (firstPerson) return null;
  const hidden = room?.hiddenFileCount ?? 0;
  return (
    <Nameplate
      name={label}
      extra={hidden > 0 ? `+${hidden} more` : null}
      accent={problem ? PALETTE.waxRed : PALETTE.bone}
      left={[box.x + 0.1, box.y + box.height, box.z + box.depth]}
      right={[box.x + box.width - 0.1, box.y + box.height, box.z + box.depth]}
    />
  );
}
/** Every mounted nameplate, so one layout pass can keep them apart. */
const plates = new Set<HTMLDivElement>();
let plateFrame = 0;

/**
 * Safety net for nameplates that meet by perspective (for example a set-back
 * wing beside an upper room): a few times a second, push any nameplate that
 * overlaps one above it down until it clears. Rendered once per scene.
 */
export function NameplateLayout() {
  useFrame(() => {
    if (++plateFrame % 10 !== 0 || plates.size < 2) return;
    const els = [...plates].filter((e) => e.style.visibility !== "hidden");
    for (const e of els) e.style.transform = "";
    const rects = els.map((e) => ({ e, r: e.getBoundingClientRect() })).sort((p, q) => p.r.top - q.r.top);
    const placed: Array<{ left: number; right: number; top: number; bottom: number }> = [];
    for (const { e, r } of rects) {
      let top = r.top;
      for (let pass = 0; pass < 8; pass++) {
        const hit = placed.find((p) => r.left < p.right && p.left < r.right && top < p.bottom && p.top < top + r.height);
        if (!hit) break;
        top = hit.bottom + 2;
      }
      if (top !== r.top) e.style.transform = `translateY(${Math.ceil(top - r.top)}px)`;
      placed.push({ left: r.left, right: r.right, top, bottom: top + r.height });
    }
  });
  return null;
}

/** Height of the nameplate above the room's top edge, in the open band below the next floor slab. */
const PLATE_LIFT = 0.38;

/**
 * A room nameplate: name, then the folded hidden count ("src, then +3 more").
 * Centred on the room's top front edge and never wider than that edge on
 * screen, so neighbouring nameplates cannot overlap. A long name is cut with
 * an ellipsis; the count always shows.
 */
export function Nameplate({
  name,
  extra,
  accent,
  left,
  right,
}: {
  name: string;
  extra: string | null;
  accent: string;
  left: [number, number, number];
  right: [number, number, number];
}) {
  const el = useRef<HTMLDivElement>(null);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const a = useMemo(() => new THREE.Vector3(), []);
  const b = useMemo(() => new THREE.Vector3(), []);
  const last = useRef(-1);
  // Html renders its children in its own root, so the element appears after mount:
  // register it from the frame loop, and drop it on unmount.
  const registered = useRef<HTMLDivElement | null>(null);
  useEffect(
    () => () => {
      if (registered.current) plates.delete(registered.current);
    },
    [],
  );

  useFrame(() => {
    const div = el.current;
    if (!div) return;
    if (registered.current !== div) {
      if (registered.current) plates.delete(registered.current);
      registered.current = div;
      plates.add(div);
    }
    a.set(left[0], left[1], left[2]).project(camera);
    b.set(right[0], right[1], right[2]).project(camera);
    const px = Math.floor((Math.abs(a.x - b.x) / 2) * size.width) - 6;
    if (px !== last.current) {
      last.current = px;
      div.style.maxWidth = `${Math.max(36, px)}px`;
      div.style.visibility = px < 36 || a.z > 1 || b.z > 1 ? "hidden" : "visible";
    }
  });

  const centre: [number, number, number] = [(left[0] + right[0]) / 2, left[1] + PLATE_LIFT, (left[2] + right[2]) / 2];
  return (
    <Html position={centre} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
      <div
        ref={el}
        title={extra ? `${name} \u00b7 ${extra}` : name}
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "baseline",
          columnGap: 4,
          boxSizing: "border-box",
          fontFamily: FONT,
          fontSize: 13,
          lineHeight: 1.2,
          color: PALETTE.bone,
          background: PALETTE.panel,
          border: `1px solid ${PALETTE.line}`,
          borderLeft: `4px solid ${accent}`,
          borderRadius: 6,
          padding: "2px 6px",
          whiteSpace: "nowrap",
          userSelect: "none",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", minWidth: 0, maxWidth: "100%" }}>{name}</span>
        {extra && <span style={{ flexShrink: 0, opacity: 0.85 }}>{`\u00b7 ${extra}`}</span>}
      </div>
    </Html>
  );
}
