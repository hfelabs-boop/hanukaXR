import React, { useRef, useMemo, useLayoutEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import { InstancedMesh, Object3D, Color, DoubleSide } from 'three';

const COUNT = 200;
const COLORS = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff'];

export const Confetti: React.FC<{ active?: boolean }> = ({ active = true }) => {
  const meshRef = useRef<InstancedMesh>(null);
  const dummy = useMemo(() => new Object3D(), []);

  // Initialize particles
  const particles = useMemo(() => {
    const data = [];
    for (let i = 0; i < COUNT; i++) {
      data.push({
        position: [0, 2, 0], // Start at center
        velocity: [
          (Math.random() - 0.5) * 10, // Explode X
          Math.random() * 10,         // Upward Y
          (Math.random() - 0.5) * 5   // Depth Z
        ],
        rotation: [Math.random() * Math.PI, Math.random() * Math.PI, 0],
        scale: Math.random() * 0.2 + 0.1,
        color: new Color(COLORS[Math.floor(Math.random() * COLORS.length)])
      });
    }
    return data;
  }, []);

  // Colors never change, so upload them once instead of every frame.
  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    particles.forEach((p, i) => mesh.setColorAt(i, p.color));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [particles]);

  // Restart the burst every time it becomes active
  const started = useRef(false);
  useLayoutEffect(() => {
    if (!active) {
      started.current = false;
      return;
    }
    if (started.current) return;
    started.current = true;
    particles.forEach((p) => {
      p.position = [0, 2, 0];
      p.velocity = [(Math.random() - 0.5) * 10, Math.random() * 10, (Math.random() - 0.5) * 5];
    });
  }, [active, particles]);

  useFrame((_state, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    if (!active) {
      // Mounted but empty: the shader is compiled at load time, not at the moment of the win
      if (mesh.count !== 0) mesh.count = 0;
      return;
    }
    if (mesh.count !== COUNT) mesh.count = COUNT;
    // Clamp delta so a backgrounded tab doesn't launch particles into space on return
    const dt = Math.min(delta, 0.1);

    particles.forEach((particle, i) => {
      // Physics
      particle.position[0] += particle.velocity[0] * dt;
      particle.position[1] += particle.velocity[1] * dt;
      particle.position[2] += particle.velocity[2] * dt;

      // Gravity
      particle.velocity[1] -= 9.8 * dt;

      // Rotation
      particle.rotation[0] += dt;
      particle.rotation[1] += dt;

      // Update Matrix
      dummy.position.set(particle.position[0], particle.position[1], particle.position[2]);
      dummy.rotation.set(particle.rotation[0], particle.rotation[1], 0);
      dummy.scale.setScalar(particle.scale);
      dummy.updateMatrix();

      mesh.setMatrixAt(i, dummy.matrix);
    });

    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, COUNT]} frustumCulled={false}>
      <planeGeometry args={[0.2, 0.2]} />
      <meshBasicMaterial side={DoubleSide} />
    </instancedMesh>
  );
};
