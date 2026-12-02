import { useEffect, useState } from 'react';
import { Camera, MathUtils, Object3D, Vector3 } from 'three';

const projected = new Vector3();

/**
 * `calculatePosition` for drei's <Html>: screen position of an object, clamped so a label of
 * about `2 * margin` pixels stays fully inside the viewport.
 */
export const keepOnScreen =
  (margin = 56) =>
  (object: Object3D, camera: Camera, size: { width: number; height: number }): [number, number] => {
    object.getWorldPosition(projected).project(camera);
    const x = MathUtils.clamp((projected.x * 0.5 + 0.5) * size.width, margin, size.width - margin);
    const y = MathUtils.clamp((-projected.y * 0.5 + 0.5) * size.height, margin, size.height - margin);
    return [x, y];
  };

const COMPACT_QUERY = '(pointer: coarse), (max-width: 767px), (max-height: 500px)';

/** True on phones / small tablets (touch screen or small viewport). Updates on resize / rotation. */
export const useCompactScreen = () => {
  const [compact, setCompact] = useState(() => typeof window !== 'undefined' && window.matchMedia(COMPACT_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(COMPACT_QUERY);
    const update = () => setCompact(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return compact;
};
